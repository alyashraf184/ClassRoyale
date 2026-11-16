# P7 ↔ schedule activity history contract

Requirement 125 (and later 126) searches the schedule activity history. That code is **not on `main`**. It exists only on the unmerged branch `origin/person-4-requirements` (omar elnahas, commit `f2d8dfe`, 14 Nov 2026), where it is labelled **requirement 123**. The P7 brief calls it Person 1 / requirement 122; who owns it is UNCONFIRMED.

P7 does not merge that branch and never edits its files. P7 reads the collection directly with the raw MongoDB driver, never writes to it, and names every field in **one file**: `server/src/services/activityHistorySources.js`. If omar renames anything before merging, only that file changes.

## Fields read (from `server/src/models/ScheduleActivityHistory.js` on that branch)

| Field | Type | Notes |
| --- | --- | --- |
| Collection | `scheduleactivityhistories` | Mongoose default for model `ScheduleActivityHistory` (no custom `collection` option) |
| `student` | ObjectId → User | |
| `studentId` | String | GUC student ID snapshot; searched **exactly** |
| `action` | `'Processed'` \| `'Reopened'` | |
| `scheduleVersion` | Number | |
| `staff` | ObjectId → User | |
| `staffName` | String | searched case-insensitively, as a contains match |
| `staffEmail` | String | searched case-insensitively, exact or prefix |
| `staffRole` | `'advisor'` \| `'coordinator'` \| `'administrator'` | |
| `reason` | String or null | set for Reopened |
| `createdAt` | Date | the activity time; sort key, newest first |

## Known gaps (raise with omar)

1. Nothing calls `recordScheduleActivity` yet, so the collection stays empty until process and reopen are wired to it.
2. The only index is `{ student: 1, createdAt: -1 }`. Searches on `studentId`, `staffName` and `staffEmail` scan the collection. That's fine at university scale; an index on `studentId` and on `staffEmail` would help.
3. `ScheduleActivityHistoryPanel` fetches its own data and has no `rows` prop, so P7 can't import it for display. The P7 page has its own table with the same columns. If the panel gains a `rows` prop, the P7 page can switch to importing it.
4. Requirement 122 or 123?
