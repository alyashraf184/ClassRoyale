import { Router } from 'express';
import rateLimit, { ipKeyGenerator, MemoryStore } from 'express-rate-limit';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { withoutPaging } from '../utils/p7Helpers.js';
import { ActivityHistoryError, buildActivityHistoryQuery } from '../services/activityHistoryQuery.js';
import {
  ActivityHistoryExportTooLargeError, exportActivityHistory, searchActivityHistory,
} from '../services/activityHistorySearchService.js';
import { csvFilename } from '../utils/csvExport.js';
import { sendError } from '../utils/userFacingError.js';

const router = Router();
// Requirements 125–126 (Person 7): Coordinators and Administrators only, set explicitly
// here for P7 (not inherited from any other module). Read-only.
router.use(requireAuth, requireRole('coordinator', 'administrator'));

// Requirement 126: exports are heavy (up to 10,000 rows), so each user may start at most
// EXPORT_RATE_LIMIT of them a minute. Keyed on the signed-in user (requireAuth has run),
// falling back to the IP address. The store is exported so tests can reset the count.
export const EXPORT_RATE_LIMIT = 10;
export const historyExportRateLimitStore = new MemoryStore();
const exportRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: EXPORT_RATE_LIMIT,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  store: historyExportRateLimitStore,
  keyGenerator: (request) => (request.authenticatedUserId
    ? `user:${request.authenticatedUserId}`
    : `ip:${ipKeyGenerator(request.ip)}`),
  message: { error: `You can export at most ${EXPORT_RATE_LIMIT} times a minute. Please wait a moment and try again.` },
});

// Requirement 126: GET /api/activity-history-search/export?q=<text>&field=<field>
// Exports every entry matching the same search as the list (page and limit are ignored).
router.get('/export', exportRateLimiter, async (request, response) => {
  try {
    const query = buildActivityHistoryQuery(withoutPaging(request.query));
    const csv = await exportActivityHistory(query);
    response.set({
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${csvFilename('schedule-activity-history')}"`,
      'Cache-Control': 'no-store',
    });
    return response.send(csv);
  } catch (error) {
    if (error instanceof ActivityHistoryError) return response.status(400).json({ error: error.message });
    if (error instanceof ActivityHistoryExportTooLargeError) return response.status(422).json({ error: error.message });
    console.error('Unable to export schedule activity history:', error.message);
    return sendError(response, error, 'exporting schedule activity history', 500);
  }
});

// GET /api/activity-history-search?page=1&limit=20&q=<text>&field=any|studentId|staffName|staffEmail
router.get('/', async (request, response) => {
  try {
    const query = buildActivityHistoryQuery(request.query);
    return response.json(await searchActivityHistory(query));
  } catch (error) {
    if (error instanceof ActivityHistoryError) return response.status(400).json({ error: error.message });
    console.error('Unable to search schedule activity history:', error.message);
    return sendError(response, error, 'searching schedule activity history', 500);
  }
});

router.use((_request, response) => response.status(404).json({ error: 'Not found.' }));

router.use((error, _request, response, _next) => {
  console.error('Schedule activity history search failed:', error.message);
  return sendError(response, error, 'searching schedule activity history', 500);
});

export default router;
