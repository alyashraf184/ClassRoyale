# Person 7 — Codebase context (reqs 98–102, 125–127)

## Status and handoff (27 Nov 2026)

| Req | Status | Where |
| --- | --- | --- |
| 98 List financial records | Done | `GET /api/extra-hours-financial-records`, admin tab "Extra-hours financial records" |
| 99 Search | Done | `q` + `field` (student ID, request ID, transaction or deferred-charge reference) |
| 100 Filter | Done | `dateFrom`, `dateTo` (inclusive, Cairo time), `settlementOption`, `status`; state in the page URL (`fr_*`) |
| 101 Details | Done | `GET /api/extra-hours-financial-records/:recordId` |
| 102 Refund / cancel | Done | `POST /api/extra-hours-financial-records/:recordId/reversal` `{ reason }`, from the record's details view. History in `extra_hours_reversals`. See below. |
| 125 Search activity history | Done | `GET /api/activity-history-search`, admin tab "Activity history search" |
| 126 Export activity history | Done | `GET /api/activity-history-search/export` |
| 127 Export financial records | Done | `GET /api/extra-hours-financial-records/export` (streamed CSV) |

All P7 endpoints are Coordinator/Administrator only and exports are limited to 10 per minute per user. Everything is read-only except requirement 102's reversal.

**Data source (since 27 Nov 2026):** Person 6 shipped reqs 83–97 on `main`. Each charge lives on its request in `extra_hours_requests` (model `ExtraHoursRequest`): `status` `Paid` (settled by `Wallet` or `Gateway`) or `Deferred` (`Installment`), `totalCostMinor`, `paymentReference`. The record ID *is* the request ID. P7 reads it through `server/src/services/financialRecordSources.js` only; see `P6_CONTRACT.md`.

**Requirement 102** (`server/src/services/extraHoursReversalService.js`, model `server/src/models/ExtraHoursReversal.js`). One transaction:
1. The request must be `Paid` (Wallet/Gateway) → becomes `Refunded`, or `Deferred` (Installment) → becomes `Cancelled`. A conditional update plus the unique `request` index on `extra_hours_reversals` make a second reversal impossible (409), even when two run at once.
2. Refunds credit the wallet with `postWalletTransaction` (kind `refund`, source `ExtraHoursRequest`/request id), which is itself idempotent. Cancellations never touch the wallet.
3. Extra hours are revoked because Person 6 counts only `Paid`/`Deferred` requests (`draftCreditHours.js`, `workflowStatus.js`). A `Cancelled` request is no longer `Deferred`, so it drops out of the next installment.
4. The request's courses are removed from the student's open (not finalized) draft for that term, and their group seats are released. A course is kept (and the reason recorded) when it is a required course of the draft, still granted by another active request, or already on a finalized schedule (applied). The open draft's validation and review state are always cleared, because its credit allowance shrank.
5. A history entry records who, when, why, the amount, the wallet credit and the removed/kept courses. The student gets a notification after commit.

**Assumptions the next person must confirm** (all names live in one file each, so a change is small):
- Person 6 fields: `docs/p7/P6_CONTRACT.md` → `server/src/services/financialRecordSources.js`. Person 6 stores no settlement date, so a record's date is the request's `updatedAt` (it moves to the reversal time after 102). If the collection is missing, the page shows "Extra-hours data isn't available yet" instead of an empty list.
- Schedule activity history comes from omar's unmerged `person-4-requirements` branch: `docs/p7/ACTIVITY_HISTORY_CONTRACT.md` → `server/src/services/activityHistorySources.js`. It stays empty until `recordScheduleActivity` is called.

**Tests** (no shared database needed; an in-memory MongoDB replica set starts automatically):
`npm run test:financial-records --workspace=server`, `npm run test:extra-hours-reversal --workspace=server`, `npm run test:activity-history-search --workspace=server`, `npm run test:csv-export --workspace=server`. The P7 test setup (`server/test/p7TestDatabase.js`) never reads `MONGODB_URI` and refuses any database not named `p7_<id>_test`.

**Known failures not caused by P7:** on `main` @ `4119180`, 15 checks in the requirement 48 (slot-change routes), 57/58 (scheduling preferences) and "atomic assignments" tests already fail against an in-memory MongoDB; the P7 merge leaves exactly the same 15.

---

Read-only audit, 14 Nov 2026. Baseline: `origin/main` @ `4119180` (PR #15). Every remote branch was fetched and searched. Paths are repo-relative. **UNCONFIRMED** marks anything not proven from code.

---

## 0. Headline findings (read first)

1. **Person 6's extra-hours code (reqs 83–97) does not exist on any branch.** On `main` and all 22 remote branches I found no extra-hours request model, payment, deferred charge, installment, settlement option or extra-hours grant. I searched file names, file contents (`extra.?hour|extraHour|deferredCharge|installment|payment|refund|financ`) and commit messages. `origin/Daniel-person-6` holds reqs 28/29/30/32/33/49 and has no extra-hours code. Reqs 98–102 and 127 therefore have **no data source to read from yet**.
2. What exists that you can build on: the **wallet ledger** (Req 89: `WalletTransaction` + `postWalletTransaction`), the request-type key `extra_credit_hours`, and the workflow statuses `Awaiting Payment Choice` / `Deferred to Next Installment`.
3. **Schedule activity history** (needed for 125/126) exists only on the unmerged branch `origin/person-4-requirements` (omar elnahas, 14 Nov). It is labelled **Req 123**, not 122. Nothing calls its write function yet, so the collection will stay empty until something does.

---

## 1. Project structure

| Item | Finding |
| --- | --- |
| Layout | npm workspaces: root `package.json` → `client/` (React 19 + Vite 7) and `server/` (Express 5 + Mongoose 8). ES modules everywhere (`"type": "module"`). |
| Server entry | `server/src/server.js` connects to the DB, then dynamically imports `server/src/app.js`. |
| Route registration | All in `server/src/app.js`: `app.use('/api/<kebab-name>', <name>Routes)`. Example: `app.use('/api/wallet', walletRoutes);` |
| Pattern | **No controllers folder.** HTTP handlers live in `server/src/routes/*Routes.js` (Express `Router`). Business logic lives in `server/src/services/*Service.js`, schemas in `server/src/models/<PascalCase>.js`, input checks in `server/src/validation/`, helpers in `server/src/utils/`. Each router ends with its own 404 and error handler (see `walletRoutes.js`). |
| Naming | camelCase files for routes and services (`walletRoutes.js`, `walletService.js`); PascalCase for models (`WalletTransaction.js`); UPPER_SNAKE constants (`WALLET_KIND_DIRECTION`). Collection names are set explicitly in snake_case (`collection: 'wallet_transactions'`). |
| Errors | Services throw typed errors with a `code` (e.g. `WalletError` codes `INVALID_INPUT`, `UNKNOWN_STUDENT`, `INSUFFICIENT_BALANCE`, `SOURCE_CONFLICT`, `BUSY`). Routes map these to HTTP status codes and `{ error: '...' }` JSON. |
| Tests | **Not Jest.** Built-in `node:test` + `node:assert/strict`, files in `server/test/<feature>.test.js`. One npm script per feature in `server/package.json` (e.g. `"test:wallet": "node --test test/wallet.test.js"`). There is no aggregate `test` script. The DB helper `server/test/mongoTestDatabase.js` (`connectToTestDatabase`, `dropTestDatabase`) reads `MONGODB_URI` from `server/.env` and swaps in a throwaway `bt_<32hex>` database. Route tests mount the router on a throwaway Express app with `express-session` (see `server/test/wallet.test.js`). There are no client tests. |
| Linting | **None.** No ESLint, Prettier or editorconfig in the repo. README: 2-space indent, single quotes, semicolons; keep the surrounding style. |

## 2. Auth and roles

- File: `server/src/middleware/auth.js`.
  - `requireAuth`: reads `request.session.userId`, loads an active `User`, and sets `request.authenticatedUserId` and `request.authenticatedUserRole`. Returns 401 otherwise.
  - `requireRole(...roles)`: returns 403 `"You do not have permission to do this."` For `advisor` it also requires an active `AdvisorMembership`.
- Role strings (`USER_ROLES` in `server/src/models/User.js`): `'normal_student'`, `'advising_student'`, `'teaching_assistant'`, `'advisor'`, **`'coordinator'`**, **`'administrator'`**.
- Usage for your reqs: `router.use(requireAuth, requireRole('coordinator', 'administrator'));` (same as `studentDirectoryRoutes.js` and the person-4 history route).
- Sessions use express-session with a Mongo store (`connect-mongo`, collection `sessions`) and the cookie `classroyale.sid`. The client always sends `credentials: 'include'`.

## 3. Person 6 extra-hours code (reqs 83–97)

**Status: NOT IMPLEMENTED anywhere.** All of the following are missing:

| Asked for | Exists? | Nearest existing thing |
| --- | --- | --- |
| Extra-hours request model | No | Only a *name*: `sourceModel: 'ExtraHoursRequest'` used as a fake source in `server/src/scripts/seedWallet.js` and `server/test/wallet.test.js`. **No such model file.** |
| Payment / transaction model | Partly | `WalletTransaction` (see below) covers **wallet** debits and credits only. There is no card or bank payment model. |
| Deferred charge model | No | Workflow status string `'Deferred to Next Installment'` in `server/src/utils/workflowStatus.js` (`ADVISING_STUDENT_WORKFLOW_STATUSES`). Display label `'Next installment'` in `client/src/utils/workflowDisplay.js`. Nothing else references it. |
| Installment model | No | — |
| Settlement option values | No | UNCONFIRMED. Inferred from statuses: likely "pay now (wallet/payment)" vs "defer to next installment". No enum exists. |
| Transaction reference | Partly | `WalletTransaction.related.reference` (string ≤ 40, nullable; seed examples `'REQ-1042'`, `'PAY-2207'`). |
| Deferred-charge reference | No | — |
| "Cancelled" request | No | The shared projection `AdvisingRequest.status` enum is `['pending','approved','rejected','withdrawn','expired']`. **There is no `cancelled` value.** |
| Where extra hours are granted | No | Nothing grants extra hours. `server/src/services/bachelorProjectRules.js:41` says: *"Humanities courses require approved and paid extra hours; the extra-hours approval and payment workflow is not available yet."* |
| "Unapplied schedule additions" | No | UNCONFIRMED. The likely target is courses added to `ScheduleDraft.courses` (`server/src/models/ScheduleDraft.js`) before the draft is processed into `User.studentProfile.processedSchedule`. Nothing links a draft course to an extra-hours request today. |

### Existing related models

**`server/src/models/WalletTransaction.js`** (collection `wallet_transactions`, append-only; updates and deletes throw):
- `student` (ObjectId → User), `seq` (1..N per student), `direction` `'credit'|'debit'`, `kind` `'refund'|'payment'` (refund ⇒ credit, payment ⇒ debit)
- `amountMinor` (positive integer **piastres**, 1 EGP = 100), `balanceAfterMinor` (≥ 0), `currency` `'EGP'`
- `related.type` `'request'|'payment'`, `related.sourceModel` (string ≤ 60), `related.sourceId` (ObjectId), `related.requestType` (key of `ADVISING_REQUEST_TYPES` or null), `related.label` (≤ 120), `related.reference` (≤ 40 or null)
- `occurredAt` (Date) plus `createdAt` / `updatedAt`
- Unique indexes: `{student, seq}` and **`{related.sourceModel, related.sourceId, kind}`**. The second guarantees a given source can be refunded at most once ("never twice").
- A student's balance is the `balanceAfterMinor` of their latest entry. There is no balance field.

**`server/src/models/AdvisingRequest.js`** (collection `advising_requests`): shared cross-module projection of requests.
- `ADVISING_REQUEST_TYPES` includes `extra_credit_hours: 'Extra credit hours'`.
- Fields: `student`, `type`, `status` (enum above), `sourceModel`, `sourceId`, timestamps. Unique on `{sourceModel, sourceId}`.
- The model comment says workflow modules must upsert this projection and update its status when the source changes. It is used by mandatory-removal, slot-change, graduation-plan and exit-exam services and by `workflowDashboardRoutes.js`.

**`server/src/models/ScheduleDraft.js`**: `student`, `term`, `groupNumber`, `courses[]` (cloned from `User.studentProfile.processedSchedule.courses` plus `requiredSlotTypes`), `requiredCourses[]`, `mandatoryCourseSelectionCompleted`, `bachelorProject`, `validationIssues[]`, `validatedAt`, `readyForStudentReviewAt/By`, `finalizedAt`, and others. It has no extra-hours fields.

## 4. Callable services (use these, don't write to the models yourself)

| Need | Function | Notes |
| --- | --- | --- |
| Credit a refund to a wallet | `postWalletTransaction(input)` in `server/src/services/walletService.js` | `input = { studentId, direction: 'credit', kind: 'refund', amountMinor, related: { type: 'request', sourceModel, sourceId, requestType: 'extra_credit_hours', label, reference }, occurredAt }`. **Idempotent**: re-posting the same `{sourceModel, sourceId, kind}` returns `{ created: false }` and the existing entry. Only works for students with role `advising_student`. Sends a student notification (`notifyWalletTransaction` in `studentNotificationService.js`). **Takes no Mongo `session` argument**, so it can't join a multi-document transaction. It is designed to be safe without one. |
| Read a wallet | `getWalletSummary(studentId)`, `listWalletTransactions(studentId, { before, limit })` | Cursor pagination on `seq`. |
| Installment changes | **None exist.** | — |
| Revoke extra hours | **None exist.** | — |
| Remove draft courses | **None for extra hours.** UNCONFIRMED whether anything in `draftAssignmentService.js` / `draftReviewService.js` is reusable. | |
| Record schedule activity | `recordScheduleActivity({ student, staff, action, scheduleVersion, reason, session })`, **on `person-4-requirements` only** | `action` is limited to `'Processed'|'Reopened'`. |

## 5. Schedule activity history (needed by 125 / 126)

**Location: unmerged branch `origin/person-4-requirements` (omar elnahas). It is not on `main`.** The code comments call it **Requirement 123**. Your brief says "Person 1 / req 122", so who owns it is UNCONFIRMED.

- **Model** `server/src/models/ScheduleActivityHistory.js` (default collection name, probably `scheduleactivityhistories`; UNCONFIRMED):
  - `student` (ObjectId → User, required), `studentId` (String, the GUC student ID snapshot)
  - `action`: enum **`['Processed', 'Reopened']`**
  - `scheduleVersion` (Number)
  - `staff` (ObjectId → User), **`staffName`**, **`staffEmail`**, `staffRole` (`'advisor'|'coordinator'|'administrator'`)
  - `reason` (String, required for Reopened)
  - **`createdAt`** (Date, default now). This is the timestamp; there is no `timestamps` option.
  - Index `{ student: 1, createdAt: -1 }`. There is **no** index on `studentId`, `staffName` or `staffEmail`.
- **Service** `server/src/services/scheduleActivityHistoryService.js`: `recordScheduleActivity(...)`. **Nothing calls it** on that branch, so no rows are written today.
- **API** `server/src/routes/scheduleActivityHistoryRoutes.js`, mounted at `/api/schedule-activity-history`, Coordinator and Administrator only:
  - `GET /` returns all rows sorted by `createdAt` desc as `{ history }`. **No search, no filter, no pagination.**
  - `GET /students/:studentId` takes a Mongo `_id`, **not** a GUC student ID, and returns `{ history }`.
- **Frontend** `client/src/admin/ScheduleActivityHistoryPanel.jsx`: a plain table with columns Student ID, Action, Version, Staff Name, GUC Email, Role, Date & Time, Reopening Reason. It has no search or export. It is opened from `client/src/admin/StudentsPage.jsx` (states `scheduleHistoryStudentId` / `showAllScheduleHistory`), not as its own AdminArea tab.

## 6. MongoDB

- Connection: `server/src/config/database.js`, using `mongoose.connect(uri, { serverSelectionTimeoutMS: 10000, authSource: 'admin' })`. The URI comes from `MONGODB_URI` in `server/.env`, which is git-ignored and **not present in this checkout**.
- Atlas or local: **UNCONFIRMED.** The README supports both and adds `DNS_SERVERS` for Atlas SRV problems, which hints that the team uses Atlas.
- Transactions: the code already relies on them (`session.withTransaction` in `server/src/services/swapService.js`, `server/src/routes/courseOfferingRoutes.js` and seed scripts). The README says "Use a replica set/Atlas for transaction-dependent operations", and the mandatory-removal tests require transaction-capable MongoDB. So **a replica set is assumed**, but whether the team DB is one is UNCONFIRMED.

## 7. Frontend

| Item | Finding |
| --- | --- |
| Router | **No react-router.** `client/src/App.jsx` (≈1,840 lines) switches on `currentView` from `client/src/hooks/useNavigationState.js` and mirrors it to `#/<view>`. |
| Coordinator/Admin pages | Users with role `administrator` or `coordinator` land on view `'admin'`, which renders `client/src/admin/AdminArea.jsx`. Tabs are a `sections` array of `{ id, label, Component }`, one list for `administrator` and one for `coordinator`. Each `Component` receives `{ onSessionExpired, userRole }`. **To add a page, add an entry to the relevant array(s).** |
| API client | **None.** Components call `fetch('/api/...', { credentials: 'include', signal })` directly. A 401 calls `onSessionExpired()`. Errors come back as `result.error`. Vite proxies `/api` to `http://127.0.0.1:5000` (`client/vite.config.js`). |
| File download pattern | `client/src/academic/transcriptDownload.js` fetches, checks the Content-Type, then turns the response into a blob and a filename via `Content-Disposition`. `client/src/admin/CourseImport.jsx` builds a CSV `Blob` client-side. |
| Components | `client/src/components/`: `Dropdown.jsx` (styled select), `LoadingState.jsx`, `PasswordInput.jsx`, `AnimatedBackground.jsx`. **No UI library** (plain CSS in `admin/admin.css`, `style.css`, `theme.css`); icons from `lucide-react`. |
| Tables / pagination | No shared table or pagination component. The reference pattern for search + filters + a results table is `client/src/admin/StudentsPage.jsx`: debounced search, a filter dropdown menu, and a query string sent to `GET /api/students?search=&...`, backed by `server/src/routes/studentDirectoryRoutes.js`, which uses `escapeRegex` for a safe regex search. Wallet pagination uses a `before`/`nextCursor` cursor. |

## 8. Overlap / existing partial implementations

| Req | Already present? |
| --- | --- |
| 98–101 (list/search/filter/details of extra-hours financial records) | **Nothing.** No financial-record model or admin finance page. The wallet routes are student-only (`requireRole('advising_student')`, `/me` only). |
| 102 (refund / cancel deferred charge) | Refund-to-wallet with "never twice" is **already guaranteed by `postWalletTransaction`'s idempotency index**. Deferred-charge cancellation, extra-hour revocation, draft-addition removal and reversal history do **not** exist. Note that `WalletTransaction` is append-only, so a "reversal" cannot edit an entry. |
| 125 (search activity history) | Base list API and table exist on `person-4-requirements`. Search by student ID, staff name or email is **not** implemented. |
| 126 (export displayed history) | Not implemented. There is no CSV/XLSX export anywhere. `exceljs` is a server dependency (used only for **import** in `server/src/validation/courseWorkbookImport.js`). `server/src/utils/csv.js` has `parseCsv` only, with no writer. |
| 127 (export filtered financial records) | Not implemented. Same export notes as 126. |

## Open questions to settle with the team

1. Is Person 6 still building 83–97? If so, which model names and field names (request, payment, deferred charge, installment, settlement option enum, `cancelled` status)?
2. Should "cancelled" be added to `AdvisingRequest.status`, or kept only on the extra-hours model?
3. Is schedule activity history Person 1 / req 122, or omar / req 123? When does `person-4-requirements` merge, and who wires `recordScheduleActivity` into process/reopen?
4. Is the team database Atlas (replica set)?
