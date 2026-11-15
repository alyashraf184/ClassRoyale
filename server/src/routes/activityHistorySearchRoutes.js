import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { ActivityHistoryError, buildActivityHistoryQuery } from '../services/activityHistoryQuery.js';
import {
  ActivityHistoryExportTooLargeError, exportActivityHistory, searchActivityHistory,
} from '../services/activityHistorySearchService.js';
import { csvFilename } from '../utils/csvExport.js';

const router = Router();
// Requirements 125–126 (Person 7): Coordinators and Administrators only, set explicitly
// here for P7 (not inherited from any other module). Read-only.
router.use(requireAuth, requireRole('coordinator', 'administrator'));

// Requirement 126: GET /api/activity-history-search/export?q=<text>&field=<field>
// Exports every entry matching the same search as the list (page and limit are ignored).
router.get('/export', async (request, response) => {
  try {
    const query = buildActivityHistoryQuery(request.query);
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
    return response.status(500).json({ error: 'Unable to export schedule activity history.' });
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
    return response.status(500).json({ error: 'Unable to search schedule activity history.' });
  }
});

router.use((_request, response) => response.status(404).json({ error: 'Not found.' }));

router.use((error, _request, response, _next) => {
  console.error('Schedule activity history search failed:', error.message);
  return response.status(500).json({ error: 'Unable to search schedule activity history.' });
});

export default router;
