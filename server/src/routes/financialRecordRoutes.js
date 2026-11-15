import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { buildFinancialRecordQuery, FinancialRecordError, readFinancialRecordId } from '../services/financialRecordQuery.js';
import {
  exportFinancialRecords, FinancialRecordExportTooLargeError, getFinancialRecord, listFinancialRecords,
} from '../services/financialRecordService.js';
import { csvFilename } from '../utils/csvExport.js';

const router = Router();
// Requirements 98–101, 127 (Person 7): read-only. Coordinators and Administrators only,
// set explicitly here for P7 (not inherited from any other module).
router.use(requireAuth, requireRole('coordinator', 'administrator'));

// GET /api/extra-hours-financial-records?page=1&limit=20
//   &q=<text>&field=any|studentId|requestId|transactionReference|deferredReference  (req 99)
router.get('/', async (request, response) => {
  try {
    const query = buildFinancialRecordQuery(request.query);
    return response.json(await listFinancialRecords(query));
  } catch (error) {
    if (error instanceof FinancialRecordError) return response.status(400).json({ error: error.message });
    console.error('Unable to list extra-hours financial records:', error.message);
    return response.status(500).json({ error: 'Unable to load extra-hours financial records.' });
  }
});

// Requirement 127: GET /api/extra-hours-financial-records/export?<the list's own parameters>
// Exports every record matching the same search and filters as the list (page and limit
// are ignored). Registered before /:recordId so "export" is never read as a record ID.
router.get('/export', async (request, response) => {
  try {
    const query = buildFinancialRecordQuery(request.query);
    const csv = await exportFinancialRecords(query);
    response.set({
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${csvFilename('extra-hours-financial-records')}"`,
      'Cache-Control': 'no-store',
    });
    return response.send(csv);
  } catch (error) {
    if (error instanceof FinancialRecordError) return response.status(400).json({ error: error.message });
    if (error instanceof FinancialRecordExportTooLargeError) return response.status(422).json({ error: error.message });
    console.error('Unable to export extra-hours financial records:', error.message);
    return response.status(500).json({ error: 'Unable to export extra-hours financial records.' });
  }
});

// Requirement 101: GET /api/extra-hours-financial-records/:recordId
router.get('/:recordId', async (request, response) => {
  try {
    const record = await getFinancialRecord(readFinancialRecordId(request.params.recordId));
    return response.json({ record });
  } catch (error) {
    if (error instanceof FinancialRecordError) {
      return response.status(error.code === 'NOT_FOUND' ? 404 : 400).json({ error: error.message });
    }
    console.error('Unable to load an extra-hours financial record:', error.message);
    return response.status(500).json({ error: 'Unable to load this financial record.' });
  }
});

router.use((_request, response) => response.status(404).json({ error: 'Not found.' }));

router.use((error, _request, response, _next) => {
  console.error('Extra-hours financial records request failed:', error.message);
  return response.status(500).json({ error: 'Unable to load extra-hours financial records.' });
});

export default router;
