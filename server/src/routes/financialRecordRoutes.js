import { Router } from 'express';
import rateLimit, { ipKeyGenerator, MemoryStore } from 'express-rate-limit';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { withoutPaging } from '../utils/p7Helpers.js';
import { buildFinancialRecordQuery, FinancialRecordError, readFinancialRecordId } from '../services/financialRecordQuery.js';
import {
  FINANCIAL_RECORD_EXPORT_COLUMNS, FinancialRecordExportTooLargeError, getFinancialRecord, listFinancialRecords,
  openFinancialRecordExport, toFinancialRecordDto,
} from '../services/financialRecordService.js';
import { csvFilename, csvHeader, csvRow } from '../utils/csvExport.js';
import { sendError } from '../utils/userFacingError.js';
import { ExtraHoursReversalError, reverseExtraHoursCharge } from '../services/extraHoursReversalService.js';

const router = Router();
// Requirements 98–102, 127 (Person 7). Read-only except requirement 102's reversal.
// Coordinators and Administrators only, set explicitly here for P7 (not inherited from any
// other module).
router.use(requireAuth, requireRole('coordinator', 'administrator'));

// Requirement 127: exports are heavy (up to 10,000 rows), so each user may start at most
// EXPORT_RATE_LIMIT of them a minute. Keyed on the signed-in user (requireAuth has run),
// falling back to the IP address. The store is exported so tests can reset the count.
export const EXPORT_RATE_LIMIT = 10;
export const financialExportRateLimitStore = new MemoryStore();
const exportRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: EXPORT_RATE_LIMIT,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  store: financialExportRateLimitStore,
  keyGenerator: (request) => (request.authenticatedUserId
    ? `user:${request.authenticatedUserId}`
    : `ip:${ipKeyGenerator(request.ip)}`),
  message: { error: `You can export at most ${EXPORT_RATE_LIMIT} times a minute. Please wait a moment and try again.` },
});

// GET /api/extra-hours-financial-records?page=1&limit=20
//   &q=<text>&field=any|studentId|requestId|transactionReference|deferredReference  (req 99)
router.get('/', async (request, response) => {
  try {
    const query = buildFinancialRecordQuery(request.query);
    return response.json(await listFinancialRecords(query));
  } catch (error) {
    if (error instanceof FinancialRecordError) return response.status(400).json({ error: error.message });
    console.error('Unable to list extra-hours financial records:', error.message);
    return sendError(response, error, 'loading extra-hours financial records', 500);
  }
});

// Requirement 127: GET /api/extra-hours-financial-records/export?<the list's own parameters>
// Exports every record matching the same search and filters as the list (page and limit
// are ignored). Registered before /:recordId so "export" is never read as a record ID.
// Resolves when the response can take more data, or when the connection has closed.
function writable(response) {
  return new Promise((resolve) => {
    const done = () => {
      response.off('drain', done);
      response.off('close', done);
      resolve();
    };
    response.on('drain', done);
    response.on('close', done);
  });
}

router.get('/export', exportRateLimiter, async (request, response) => {
  let cursor = null;
  try {
    const query = buildFinancialRecordQuery(withoutPaging(request.query));
    // Validation, the source check, the count and the cap all happen before any data is
    // sent, so those failures still get a normal JSON error.
    const exported = await openFinancialRecordExport(query);
    cursor = exported.cursor;

    // A CSV body cannot carry meta, so missing sources are named in a header instead.
    if (exported.sourcesMissing.length) response.set('X-Financial-Record-Sources-Missing', exported.sourcesMissing.join(','));
    response.set({
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${csvFilename('extra-hours-financial-records')}"`,
      'Cache-Control': 'no-store',
    });
    response.write(csvHeader(FINANCIAL_RECORD_EXPORT_COLUMNS));

    // Rows are written as the cursor yields them, waiting whenever the client is slower.
    // If the client disconnects, the loop stops and the cursor is closed below.
    if (cursor) {
      for await (const record of cursor) {
        if (response.destroyed) break;
        if (!response.write(csvRow(toFinancialRecordDto(record), FINANCIAL_RECORD_EXPORT_COLUMNS))) await writable(response);
      }
    }
    if (!response.destroyed) response.end();
  } catch (error) {
    if (!response.headersSent) {
      if (error instanceof FinancialRecordError) return response.status(400).json({ error: error.message });
      if (error instanceof FinancialRecordExportTooLargeError) return response.status(422).json({ error: error.message });
      console.error('Unable to export extra-hours financial records:', error.message);
      return sendError(response, error, 'exporting extra-hours financial records', 500);
    }
    // Part of the file was already sent: log, and cut the connection so the download fails
    // visibly instead of looking like a complete (but shortened) file.
    console.error('Extra-hours financial records export failed while streaming:', error.message);
    response.destroy();
  } finally {
    if (cursor) await cursor.close().catch(() => {});
  }
  return undefined;
});

// Requirement 101: GET /api/extra-hours-financial-records/:recordId
router.get('/:recordId', async (request, response) => {
  try {
    return response.json(await getFinancialRecord(readFinancialRecordId(request.params.recordId)));
  } catch (error) {
    if (error instanceof FinancialRecordError) {
      return response.status(error.code === 'NOT_FOUND' ? 404 : 400).json({ error: error.message });
    }
    console.error('Unable to load an extra-hours financial record:', error.message);
    return sendError(response, error, 'loading this financial record', 500);
  }
});

// Requirement 102: POST /api/extra-hours-financial-records/:recordId/reversal  { reason }
// Cancels the request: refunds a paid charge to the wallet, or cancels an unpaid deferred
// charge (no wallet credit), revokes its extra hours and unapplied schedule additions, and
// keeps the reversal in the history. A second reversal of the same charge answers 409.
const REVERSAL_STATUS = { INVALID_INPUT: 400, NOT_FOUND: 404, NOT_ELIGIBLE: 409 };
router.post('/:recordId/reversal', async (request, response) => {
  try {
    const recordId = readFinancialRecordId(request.params.recordId);
    const reversal = await reverseExtraHoursCharge(recordId, {
      reason: request.body?.reason,
      actor: { id: request.authenticatedUserId, role: request.authenticatedUserRole },
    });
    const { record } = await getFinancialRecord(recordId);
    return response.status(201).json({
      message: reversal.kind === 'refund'
        ? 'The charge was refunded to the student\'s wallet.'
        : 'The deferred charge was cancelled and removed from the next installment.',
      record,
    });
  } catch (error) {
    if (error instanceof FinancialRecordError) return response.status(400).json({ error: error.message });
    if (error instanceof ExtraHoursReversalError) return response.status(REVERSAL_STATUS[error.code] ?? 400).json({ error: error.message });
    console.error('Unable to reverse an extra-hours charge:', error.message);
    return response.status(500).json({ error: 'Unable to cancel this charge.' });
  }
});

router.use((_request, response) => response.status(404).json({ error: 'Not found.' }));

router.use((error, _request, response, _next) => {
  console.error('Extra-hours financial records request failed:', error.message);
  return sendError(response, error, 'loading extra-hours financial records', 500);
});

export default router;
