# ClassRoyale University Schedule Management System

ClassRoyale is a MERN application for the German University in Cairo (GUC). It brings student timetables, academic advising, course administration, scheduling preferences, academic history, transcripts and wallet records into one role-based portal. Normal Students, Advising Students, Advisors, Coordinators, Administrators and Teaching Assistants receive access appropriate to their responsibilities.

This guide follows the supplied README template and documents the current implementation for Sprint 2 review. Requirement numbers in the detailed reference identify the corresponding coursework requirements; they are not claims that every requirement in the assignment has been completed.

**Contents:** [Motivation](#motivation) · [Code Style](#code-style) · [Screenshots](#screenshots) · [Tech/Framework used](#techframework-used) · [Features](#features) · [Code Examples](#code-examples) · [Installation](#installation) · [API reference](#api-reference) · [Tests](#tests) · [How to Use?](#how-to-use) · [Contribute](#contribute) · [Credits](#credits) · [License](#license) · [Detailed implementation reference](#detailed-implementation-reference)

## Motivation

University scheduling involves more than selecting courses: students need suitable lecture, tutorial and lab groups, staff need to track advising progress, and academic decisions depend on prerequisites and completed coursework. ClassRoyale aims to put those connected tasks in one place, reduce repeated manual coordination, and make current schedules and pending actions visible to students and staff. It is developed as an Advanced Computer Lab coursework project using the MERN stack.

## Code Style

The project uses JavaScript ES modules (`import` / `export`) and React function components with hooks. It does not claim compliance with StandardJS, XO or another enforced preset.

| Convention | Example / guidance |
| --- | --- |
| `camelCase` functions, variables and fields | `validateTermInput`, `studentProfile`, `assignedAdvisor` |
| `PascalCase` components and Mongoose models | `StudentSchedulePage.jsx`, `User.js`, `CourseOffering.js` |
| `UPPER_SNAKE_CASE` shared constants | `STUDENT_ID_PREFIXES`, `SLOT_TYPES`, `MAX_OTP_ATTEMPTS` |
| Descriptive module names | `advisorRoutes.js`, `walletService.js`, `courseValidation.js` |
| Tests alongside the server test directory | `server/test/<feature>.test.js`, using `node:test` and `node:assert/strict` |
| CSS classes | Usually lowercase words separated by hyphens, such as `page-heading-row` |

Most modules use two-space indentation, single-quoted JavaScript strings and semicolons; some offering code uses four spaces. Keep the surrounding style when editing. Put HTTP handlers in `routes/`, business logic in `services/`, data schemas in `models/`, and input checks in `validation/`. Resolve identity from the authenticated session, validate input on the server, return clear error responses, and keep credentials out of source control.

## Screenshots

Five screenshots of the running development application, refreshed on 11 October 2026 with ClassRoyale branding using a local read-only capture harness and the seeded **Test Advising Student** data. The harness blocks API writes and supplies the demo account session locally. These are stored in the repository, so they render on GitHub without external image hosting. Demo data and deadline state may differ after reseeding.

### 1. Sign in

Students and staff enter their GUC email and password; password recovery starts from this page.

![ClassRoyale sign-in page with GUC email and password fields](docs/screenshots/01-sign-in.jpg)

### 2. Student profile

The profile shows student information, the assigned Advisor and the derived workflow status.

![Demo Advising Student profile showing academic information and assigned Advisor](docs/screenshots/02-student-profile.jpg)

### 3. Academic history

The history page presents completed, current and remaining coursework. This screenshot shows the academic summary and completed-course table with credits and grades.

![Demo academic history showing coursework, GPA and credit information](docs/screenshots/03-academic-history.jpg)

### 4. Scheduling preferences

Ranked preferences are visible for the selected term. This screenshot demonstrates the read-only state after the advising deadline.

![Ranked scheduling preferences for a closed advising term](docs/screenshots/04-scheduling-preferences.jpg)

### 5. Wallet

The wallet displays the current balance and transaction history. This account had no transactions at capture time, so the screenshot shows the supported empty state; `seed:wallet` adds the separate sample ledger.

![Student wallet with zero balance and an empty transaction history](docs/screenshots/05-wallet.jpg)

## Tech/Framework used

The main stack is **MongoDB, Express, React and Node.js (MERN)**. Exact installed versions are pinned by `package-lock.json`; the versions below were checked from installed package metadata during this review.

| Technology | Verified version | Purpose |
| --- | --- | --- |
| Node.js / npm | 24.15.0 / 11.12.1 in the review environment | JavaScript runtime and npm workspaces |
| React / React DOM | 19.3.0 | Component-based student and staff interfaces |
| Vite / React plugin | 7.3.6 / 5.2.0 | Development server, React integration and frontend bundling |
| Express | 5.2.1 | HTTP API and route middleware |
| MongoDB / Mongoose | MongoDB server version depends on deployment; Mongoose 8.24.4 | Persistence, schemas, indexes and data access |
| `express-session` / `connect-mongo` | 1.19.0 / 6.0.0 | HTTP-only session cookies and MongoDB session storage |
| `bcryptjs` / `express-rate-limit` | 3.0.3 / 8.7.0 | Password hashing and OTP request/confirmation limits |
| Nodemailer | 10.0.13 | Password-reset and Advisor membership email |
| ExcelJS / PDFKit | 4.4.0 / 0.20.2 | Curriculum workbook import and transcript PDF generation |
| Lucide React | 1.50.0 | Interface icons |
| `cors` / `dotenv` / `concurrently` | 2.8.6 / 16.6.1 / 9.2.4 | Origin configuration, environment loading and combined development startup |
| Native `fetch`, CSS, `node:test` | Platform/runtime features | Client API requests, styling and automated tests |

### Project layout

```text
ClassRoyale/
├── README.md
├── package.json                 # Workspace scripts
├── package-lock.json            # Dependency lockfile
├── client/
│   ├── src/App.jsx              # Authentication, account menus and view selection
│   ├── src/admin/               # Terms, courses, offerings, directories, schedules
│   ├── src/advising/            # Advisor student directory and details
│   ├── src/academic/            # Academic history, transcripts, candidates
│   ├── src/preferences/         # Student and staff preference views
│   └── src/wallet/              # Student wallet
├── server/
│   ├── .env                     # Private local configuration (ignored by Git)
│   ├── src/config/              # Environment and database connection
│   ├── src/middleware/          # Authentication, roles and OTP limits
│   ├── src/models/              # Mongoose schemas
│   ├── src/routes/              # Express API endpoints
│   ├── src/services/            # Workflow, schedules, email, ledger and PDF logic
│   ├── src/validation/          # Course, offering, term and preference validation
│   ├── src/scripts/             # Development seeds and data migrations
│   └── test/                    # Unit and database/HTTP integration tests
└── docs/
    ├── screenshots/             # Five application screenshots
    └── postman/                 # Importable API smoke-test collection
```

The browser calls `/api/*`; Vite proxies those requests to `127.0.0.1:5000` in development. Express handlers call services/models, MongoDB stores application data and sessions, and protected handlers enforce session ownership and role checks. The authorization gap listed above is an exception that must be fixed.

## Features

| Area | Implemented features |
| --- | --- |
| Authentication and accounts | Role-aware GUC email sign-in, logout, inactive-account rejection, MongoDB-backed sessions, OTP password reset/change and role-appropriate profiles |
| Notifications | Recent notification bell, complete notification list, unread counts, per-user read/unread updates, schedule-review/processing events, wallet events, swap-request events and advisor assignment/slot-change events |
| Advising deadline reminders | Advisors and Coordinators receive one deduplicated in-app digest at 7, 3 and 1 day before the deadline, showing the total number of open advising-student schedules |
| Advisor notifications | In-app notifications when an Advisor receives an advising student assignment or an assigned student submits/withdraws a slot-change request |
| Probation warnings | Persisted advising-student semester standings, startup/hourly scans after completed consecutive probation semesters, and deduplicated warning emails |
| Academic terms | Term creation/editing with season/year, teaching dates, advising/swap deadlines and date validation |
| Course catalogue | Course creation/view/edit/delete; credit, faculty, season and prerequisite validation; flat CSV and curriculum CSV/XLSX import with whole-file validation |
| Course offerings | Term-linked offerings, instructors, eligible majors/semesters, lecture/tutorial/lab groups, repeated weekly meetings, room/time/capacity details and publication controls |
| Student administration | Coordinator/Administrator directory, search/filter/detail views, derived workflow status/blocking step, Administrator activation controls and Coordinator Advisor assignment/reassignment with history and conflict checks |
| Advisor membership | Coordinator roster management, eligible Advisor/TA lookup, addition/removal, role promotion/demotion, conditional reassignment restoration, membership history and explicit email retries |
| Advisor workspace | Browse all Advising Students, search by academic ID/name/email, combined filters, open details, inspect current schedules and review academic records/preferences |
| Standard schedules | Create/edit/publish standard templates and assign student groups; validate required session types and timetable clashes |
| Current schedules and review | Weekly student/staff timetable views, repeated meetings, staff draft-group editing, completion checks, Advisor/Coordinator review-ready marking and invalidation of stale review approvals |
| Schedule swaps | Normal Student eligibility list, destination selection, persisted open requests and request withdrawal; completion still requires a future staff-side acceptance workflow |
| Course-offering duplication | Administrators can copy an earlier term's offerings into a later term as unpublished drafts; existing courses are skipped and room/instructor conflicts are flagged for review |
| Academic history and transcripts | Completed/current/remaining courses, grades, GPA/credits, prerequisite indicators, attended-year transcripts, makeup sections and PDF download |
| Scheduling preferences | Advising Student ranked day/time/group preferences and notes, version checks, deadline enforcement and read-only Advisor/Coordinator views |
| Mandatory-course candidates | Staff read-only candidate calculation from history/catalogue and approved removal records, with totals and explanatory reasons |
| Wallet | Own-wallet balance in EGP, paginated history, empty state, integer-piastre append-only ledger service, overdraft prevention and idempotent posting |
| Development tooling | Role-based demo accounts/cohort, profile/history/notification/preference/wallet fixtures, curriculum/timetable seeds, migration scripts and requirement 31 review scenarios |

Detailed permissions, edge cases and seed commands are retained in the [implementation reference](#detailed-implementation-reference).

## Code Examples

These five function snippets come from the application source. Open the linked modules for their imports, constants and surrounding logic.

### 1. Validate an academic student ID

Source: [`isValidStudentId`](server/src/utils/studentId.js). `studentIdPattern` accepts the allowed cohort prefixes and a four- or five-digit suffix.

```js
export function isValidStudentId(studentId) {
  return typeof studentId === 'string' && studentIdPattern.test(studentId);
}
```

### 2. Normalize repeated weekly meetings

Source: [`meetingsOf`](server/src/services/scheduleMeetings.js). This also supports legacy slots that store one meeting directly.

```js
export function meetingsOf(slot) {
  return !slot ? [] : slot.meetings?.length ? slot.meetings : [slot];
}
```

### 3. Validate a meeting before displaying a schedule

Source: [`validMeeting`](server/src/services/scheduleVisibility.js). `days` contains recognized weekday names and `time` validates 24-hour `HH:mm` values.

```js
export function validMeeting(slot) {
  return !!slot?.room && days.includes(slot.day)
    && time.test(slot.startTime) && time.test(slot.endTime)
    && slot.startTime < slot.endTime;
}
```

### 4. Sort student preferences without changing the stored array

Source: [`rankedItems`](server/src/services/schedulingPreferenceSerializer.js).

```js
export function rankedItems(preference) {
  return [...(preference.items ?? [])].sort((left, right) => left.rank - right.rank);
}
```

### 5. Check whether a student has submitted preferences

Source: [`hasSubmittedPreferences`](server/src/services/schedulingPreferenceSerializer.js). Clearing every item and the note counts as no submission.

```js
export function hasSubmittedPreferences(preference) {
  return Boolean(preference && (preference.items?.length || preference.note));
}
```

## Installation

### Prerequisites

- Node.js **20.19+ within the Node 20 line, or 22.12+ on newer supported lines**, with npm. The review used Node 24.15.0. Vite's engine requirement is `^20.19.0 || >=22.12.0`.
- A reachable MongoDB deployment: local MongoDB or Atlas. Use a replica set/Atlas for transaction-dependent operations.
- Git to clone the repository, and SMTP credentials if testing email delivery.

### Set up and run

1. Clone the repository and enter its directory:

   ```sh
   git clone https://github.com/Advanced-Computer-Lab-2026/Batates.git ClassRoyale
   cd ClassRoyale
   ```

2. Install both workspaces from the root using the committed lockfile:

   ```sh
   npm ci
   ```

3. Create `server/.env` in your editor. Generate a session secret with:

   ```sh
   node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
   ```

   Add the following configuration, replacing the placeholder secret and optional SMTP values:

   ```dotenv
   MONGODB_URI=mongodb://127.0.0.1:27017/classroyale
   SESSION_SECRET=replace-with-the-generated-secret
   PORT=5000
   CLIENT_ORIGIN=http://localhost:5173
   NODE_ENV=development

   # Required for password-reset and Advisor membership emails:
   SMTP_HOST=your-smtp-host
   SMTP_PORT=587
   SMTP_SECURE=false
   SMTP_USER=your-smtp-user
   SMTP_PASS=your-smtp-password
   MAIL_FROM=your-sender-address
   # Optional separate OTP digest secret; otherwise SESSION_SECRET is used:
   # OTP_SECRET=another-generated-secret
   # Optional DNS override for Atlas SRV lookup problems:
   # DNS_SERVERS=1.1.1.1,8.8.8.8
   ```

   `server/.env` is ignored by Git. For Atlas, supply your private connection URI. SMTP port 465 typically uses `SMTP_SECURE=true`; use the settings supplied by your provider. Gmail requires an App Password. Restart the API after configuration changes. SMTP can be omitted for non-email browsing, but email actions then fail.

4. Seed development accounts into a **development database**. In PowerShell:

   ```powershell
   $env:SEED_PASSWORD = "DevTestPass123!"
   npm.cmd run seed --workspace=server
   ```

   The password is a public demo example; choose your own development value of at least 12 characters. The seed resets the listed accounts to that value and refuses production mode. It creates the accounts below and an inactive student for access checks.

   | Account | Role |
   | --- | --- |
   | `normal.student@student.guc.edu.eg` | Normal Student |
   | `advising.student@student.guc.edu.eg` | Advising Student |
   | `test.advisor@guc.edu.eg` | Advisor |
   | `test.coordinator@guc.edu.eg` | Coordinator |
   | `test.administrator@guc.edu.eg` | Administrator |
   | `inactive.student@student.guc.edu.eg` | Inactive Normal Student; login is rejected |

   The base seed does not establish active Advisor roster membership. Sign in as Coordinator and add the Advisor through **Administration → Advisors** before testing Advisor-only views.

5. Optionally populate the existing demo users with additional data:

   ```sh
   npm run seed:profiles --workspace=server
   npm run seed:notifications --workspace=server
   npm run seed:academic-history --workspace=server
   npm run seed:scheduling-preferences --workspace=server
   npm run seed:wallet --workspace=server
   ```

   These commands write to the configured application database. The preferences seed reuses an open term or creates a suitable demo term when possible; scheduling demonstrations also need published offerings/templates. Read the detailed seed and migration notes before running additional fixtures against existing data. The wallet seed is idempotent and supplies sample refunds/payments.

6. Start the client and API:

   ```sh
   npm run dev
   ```

7. Open `http://localhost:5173`; check API health at `http://localhost:5000/api/health`. Keep the terminal running and use Ctrl+C to stop it. On PowerShell, use `npm.cmd` when execution policy blocks `npm.ps1`.

### Build and scripts

| Command from repository root | Purpose |
| --- | --- |
| `npm run dev` | Start React and API together |
| `npm run dev:client` / `npm run dev:server` | Start one workspace |
| `npm run build` | Build React into `client/dist` |
| `npm run preview --workspace=client` | Preview the frontend build; API routing must also be configured |
| `npm start` | Start the API only |
| `node --test --test-concurrency=1 server/test/*.test.js` | Run all committed automated tests |

Vite's development proxy currently targets API port 5000. Changing `PORT` alone will not update that proxy; change `client/vite.config.js` as well. If either port is occupied, stop the conflicting process or deliberately configure both sides. For `querySrv ECONNREFUSED`, use an approved DNS resolver via `DNS_SERVERS`. A healthy API response means startup completed, not that every feature or SMTP delivery is working.

## API reference

Development base URL: `http://localhost:5000`. Request/response bodies are JSON except transcript PDFs. Sign in first and keep the `classroyale.sid` session cookie; browser requests use `credentials: 'include'`. Use the API host consistently in Postman so its cookie jar can preserve the session. IDs in staff routes are MongoDB document IDs, not the formatted academic student ID.

| Method and route | Access | Input / result |
| --- | --- | --- |
| `GET /api/health` | Public | API startup health: `status` and `database` |
| `POST /api/auth/login` | Public | `{ email, password }`; returns `user` and sets session cookie |
| `POST /api/auth/logout` | Session logout | Destroys session and clears its cookie |
| `GET /api/auth/me` | Session inspection | Current `user`, or no signed-in user |
| `POST /api/auth/password-reset/request` | Public, rate limited | `{ email }`; sends an OTP for an eligible account |
| `POST /api/auth/password-reset/confirm` | Public, rate limited | `{ email, code, newPassword }`; validates OTP and changes password |
| `GET /api/profile/me` | Active signed-in user | `{ profile }` for session owner |
| `GET /api/notifications?limit=5` | Active signed-in user | Recent own notifications and unread count; omit limit for all |
| `PATCH /api/notifications/:notificationId/read-state` | Notification owner | `{ isRead: true }` or `false` |
| `GET /api/terms` | Administrator / Coordinator | `{ terms }` |
| `POST /api/terms` | Administrator | Season, year and required date fields; creates a term |
| `GET /api/courses` | Administrator | Course catalogue |
| `POST /api/courses/import` | Administrator | See [course import](#course-import-requirement-128) for formats and validation |
| `GET /api/course-offerings?termId=<id>` | Currently unguarded | Offerings and group capacity; see authorization issue |
| `PATCH /api/course-offerings/:id/publish` | Administrator | `{ isPublished: true }` or `false`; dependency checks apply |
| `GET /api/advisors` | Coordinator | Active advising roster |
| `POST /api/advisors` | Coordinator | `{ email }`; adds an eligible existing account |
| `PATCH /api/advisors/remove` | Coordinator | `{ email }`; removes membership and updates assignments |
| `PATCH /api/students/:id/advisor` | Coordinator | `{ advisorId, expectedAdvisorId, expectedAssignmentVersion }` |
| `GET /api/advising-students` | Active roster Advisor | Advising directory; search and combined filters supported |
| `GET /api/advising-students/:id` | Active roster Advisor | Advising-student details |
| `GET /api/student-schedule/me/current` | Normal / Advising Student | Own visible timetable |
| `GET /api/student-schedule/students/:id/current` | Advisor / Coordinator / Administrator | Staff timetable view |
| `POST /api/student-schedule/students/:id/review-ready` | Advisor / Coordinator | Marks a complete current draft for student review; revision checks apply |
| `GET /api/student-schedule/me/swap-destinations` | Normal Student | Eligible destination groups and the student's open request |
| `POST /api/student-schedule/me/swap-destinations` | Normal Student | `{ destinationTemplateId }`; records one eligible open swap request |
| `DELETE /api/student-schedule/me/swap-destinations` | Normal Student | Withdraws the student's open swap request |
| `POST /api/course-offerings/duplicate` | Administrator | `{ sourceYear, sourceSeason, targetTermId }`; copies earlier offerings as unpublished drafts and reports skipped courses/conflicts |
| `POST /api/academic-standing/students/:id` | Advisor / Coordinator / Administrator | `{ termId, standing }`; records an advising student's semester standing and sends the second-consecutive-probation warning when applicable |
| `POST /api/slot-change-requests` | Advising Student | `{ termId, reason }`; records a pending slot-change request and notifies the assigned Advisor |
| `DELETE /api/slot-change-requests/:id` | Advising Student | Withdraws the student's pending slot-change request and notifies the assigned Advisor |
| `GET /api/academic-history/me` | Advising Student | `{ academicHistory }` for session owner |
| `GET /api/academic-history/me/transcripts` | Advising Student | `{ years }`, attended academic years |
| `GET /api/academic-history/me/transcripts/:academicYear` | Advising Student | Transcript JSON, e.g. year `2024-2025` |
| `GET /api/academic-history/me/transcripts/:academicYear/pdf` | Advising Student | PDF attachment for that year |
| `GET /api/scheduling-preferences/me/terms` | Advising Student | Available preference terms |
| `PUT /api/scheduling-preferences/me/terms/:termId` | Advising Student, before deadline | Ranked items/note with version checks; see detailed preference contract |
| `GET /api/mandatory-candidates/students/:id` | Advisor / Coordinator | Read-only mandatory-course candidates |
| `GET /api/mandatory-course-removal-requests?search=<term>&advisorId=<id>&status=<status>&from=<date>&to=<date>` | Coordinator | Search and filter mandatory-course removal requests |
| `GET /api/mandatory-course-removal-requests/:id` | Coordinator | Minimal detail for one removal request |
| `POST /api/mandatory-course-removal-requests/:id/decision` | Coordinator | `{ decision, responseNote }`; atomically approves or rejects |
| `GET /api/mandatory-course-removal-requests/students/:id/options` | Active Advisor | Eligible mandatory-course removal reasons |
| `POST /api/mandatory-course-removal-requests/students/:id` | Active Advisor | `{ courseId, reasonType, reason }`; submits a pending removal request |
| `GET /api/eligible-other-courses/students/:id/terms` | Advisor / Coordinator | Published terms with offerings eligible for the student's major and semester |
| `GET /api/eligible-other-courses/students/:id/terms/:termId` | Advisor / Coordinator | Read-only courses eligible in the selected term |
| `GET /api/wallet/me` | Advising Student | `{ wallet: { balanceMinor, currency, transactionCount, lastTransactionAt } }` |
| `GET /api/wallet/me/transactions?limit=20` | Advising Student | `{ transactions, nextCursor }`; pass cursor as `before` for next page |

Advisor access on protected staff routes additionally requires active roster membership. Protected routes generally return `401` when unauthenticated, `403` for a forbidden role, `400` for invalid input, `404` for unavailable targets and `409` for conflicting revisions/assignments; OTP limits return `429`. See each route's source for its exact contract and exceptions.

Example authenticated browser request:

```js
const response = await fetch('/api/wallet/me', { credentials: 'include' });
if (!response.ok) throw new Error(`Wallet request failed: ${response.status}`);
const { wallet } = await response.json();
console.log(wallet.balanceMinor / 100, wallet.currency);
```

A wallet balance of `170000` minor units represents EGP 1,700.00; amounts are stored as whole piastres. For five-plus runnable API checks, import the [Postman collection](docs/postman/ClassRoyale.postman_collection.json).

## Tests

### Existing automated suite

Tests use **Node.js's built-in test runner**, not Jest. They include unit checks plus Mongoose/HTTP integration tests. From the root:

```sh
# Fast checks that do not need a running database:
node --test server/test/studentId.test.js server/test/workflowStatus.test.js server/test/courseCreditValidation.test.js server/test/courseOfferingGroupValidation.test.js server/test/timetableDistribution.test.js

# Entire suite, including database-backed tests:
node --test --test-concurrency=1 server/test/*.test.js
```

Database tests load `MONGODB_URI` from `server/.env`, replace its database name with a unique `bt_<32 hex digits>` test database, and drop only that temporary database during cleanup. The MongoDB user must have permission to create/drop those databases. They do not require MongoDB specifically on port 27017 when the configured URI points elsewhere. Tests that open a local HTTP listener also need local socket permissions. Mail-related integration tests capture messages instead of sending real SMTP mail.

| Test case | Existing source | What is checked |
| --- | --- | --- |
| Student ID validation | [`studentId.test.js`](server/test/studentId.test.js) | Valid cohort prefixes and four/five-digit suffixes; malformed IDs rejected |
| Workflow status derivation | [`workflowStatus.test.js`](server/test/workflowStatus.test.js) | Statuses and blocking steps derived from schedule/draft state and restricted by role |
| Offering credit allocation | [`courseCreditValidation.test.js`](server/test/courseCreditValidation.test.js) | Odd catalogue credits accepted; offering counts validated against credits |
| Required weekly meetings | [`courseOfferingGroupValidation.test.js`](server/test/courseOfferingGroupValidation.test.js) | Missing, overlapping and malformed repeated sessions rejected |
| Clash-free timetable planning | [`timetableDistribution.test.js`](server/test/timetableDistribution.test.js) | Weekday distribution, resource conflicts, repeated meeting counts and preserved input |
| Advisor assignment | [`advisorAssignment.test.js`](server/test/advisorAssignment.test.js) | Authorization, history preservation and competing assignment updates |
| Session-owned academic history | [`academicHistory.test.js`](server/test/academicHistory.test.js) | Role checks, own-history access, academic summaries and private-field exclusion |
| Wallet ledger | [`wallet.test.js`](server/test/wallet.test.js) | No overdrafts, append-only rules, idempotent/parallel posts, pagination and ownership |
| Current draft review | [`studentSchedule.test.js`](server/test/studentSchedule.test.js) | Complete sessions, staff permissions, stale reviews and approval invalidation |

Example of a runnable test of the real function (run from the repository root):

```sh
node --input-type=module -e "import assert from 'node:assert/strict'; import { isValidStudentId } from './server/src/utils/studentId.js'; assert.equal(isValidStudentId('64-12345'), true); assert.equal(isValidStudentId('02-1234'), false);"
```

**Recorded verification, 11 October 2026:** the frontend production build passed, and the five-file fast command above passed **23 tests with zero failures**. The full suite also passed **197 tests with zero failures, skips or cancellations**, using isolated MongoDB test databases (approximately 233 seconds). The first build attempt encountered a sandbox filesystem `EPERM`; rerunning with the required local filesystem access passed. That was an execution-environment restriction, not a client build defect.

### Postman API tests

The rubric accepts Postman tests. Import [`docs/postman/ClassRoyale.postman_collection.json`](docs/postman/ClassRoyale.postman_collection.json), set `baseUrl` to `http://localhost:5000`, set `email` to the demo Advising Student and set `password` privately to the password used during seeding. Start the API, then run the collection **in order** with the cookie jar enabled. No SMTP or wallet seed is required; an empty wallet/history is a valid result. The collection signs in, makes read-only checks and logs out; it does not modify academic or financial records.

| Postman check | Expected result |
| --- | --- |
| API health | `200`, `status: "ok"` |
| Demo Advising Student sign-in | `200`, correct email/role and session cookie |
| Own profile | `200`, correct owner and no password hash |
| Own academic history | `200`, `academicHistory` object |
| Own wallet | `200`, integer balance in EGP |
| Wallet transaction page | `200`, array and cursor field |
| Invalid page size | `400` for `limit=0` |
| Logout and protected access | Successful logout followed by `401` on own-profile access |

The collection contains actual `pm.test` assertions for these cases. On 11 October 2026 it was executed with **Newman**, the Postman collection runner: **9 requests and 18 assertions passed, with zero failures**. The [verification record](docs/TEST_RESULTS.md) includes the results. To repeat from PowerShell, set the demo password privately in the environment and run:

```powershell
$env:CLASSROYALE_DEMO_PASSWORD = "your-seeded-demo-password"
npx.cmd --yes newman run docs/postman/ClassRoyale.postman_collection.json --env-var "password=$env:CLASSROYALE_DEMO_PASSWORD"
Remove-Item Env:CLASSROYALE_DEMO_PASSWORD
```

This downloads/runs Newman from npm without adding it to the project's dependencies. Save the Postman Runner report if the assessor specifically requires execution evidence from the Postman desktop interface; the verified Newman run executes the same collection assertions. The Node suite is an additional, separate test run.

## How to Use?

1. Complete [Installation](#installation), start the application and open `http://localhost:5173`.
2. Sign in with a seeded account's GUC email and the password chosen during seeding. An inactive account cannot sign in. The accounts created by the test-data seed, with what each one tests, are listed in [`docs/TEST_ACCOUNTS.md`](docs/TEST_ACCOUNTS.md).
3. Open the account menu in the upper-right corner. Choose **Profile** to inspect your identity and, for students, academic information. The notification bell opens recent notifications; its full-list action opens all notifications. Read/unread changes apply only to your own notifications.
4. As an **Advising Student**, use **Academic history**, then **View transcripts** to choose an attended year and download its PDF. Open **Scheduling preferences**, choose a term, and rank supported preferences/add a note while its deadline is open. Saved preferences remain visible after closure. Open **My wallet** for your balance and history; use **Load more** when more entries exist.
5. As a **Normal Student**, open **My schedule** to inspect the assigned timetable and the swap-destination page. Select an eligible group and submit one swap request; the request is stored in the database, changes the student's status to **Swap Request Open**, and can be withdrawn from the same page. A student without an assigned schedule sees the corresponding empty state.
6. As an **Administrator**, open **Administration** to manage terms, catalogue courses/imports and course offerings. Create the course and term before creating an offering, supply every required meeting, then publish eligible offerings. Standard schedules can be created/published and student groups assigned through their administration page.
7. As a **Coordinator**, open **Administration → Advisors** and add an eligible existing Advisor/TA by GUC email. In **Student directory**, open an Advising Student to assign/reassign an active roster Advisor. Review the history and reload details if another update causes a conflict. Failed membership email deliveries appear in the retry list.
8. As an **Advisor** with active roster membership, open **Advising students**. Search by ID/name/email, combine filters, and open a student's details to inspect history, transcripts, preferences and schedules. Advisors/Coordinators can edit supported draft group assignments and mark complete drafts ready for student review; Administrators have read-only draft review access.
9. Use **Refresh** where available to load changes made by another user. When finished, open the account menu and choose **Log out**.

### Test data

`npm run seed:test-data --workspace=server` prints what the test-data seed would change. `npm run seed:test-data --workspace=server -- --apply` writes it, after backing up every collection to `server/seed-backups/<timestamp>/` (gitignored). The seed repairs the database in place and is safe to re-run; existing accounts keep their IDs and are renamed. It creates:

- the CSEN and DMET catalogue;
- past terms (Winter 2022 to Summer 2026) with generated transcripts, failures, makeups and standings;
- Winter 2026 as the scheduling term, with distinct CSEN and DMET timetables, standard schedule templates and processed schedules;
- advising drafts in every workflow state;
- swap, slot-change, removal, exit-exam, graduation-plan and extra-hours requests;
- wallets, financial records and activity history.

Every account gets the password `DevTestPass123!` (or `SEED_PASSWORD`). The seed then checks the data through the application's own services and regenerates [`docs/TEST_ACCOUNTS.md`](docs/TEST_ACCOUNTS.md), which lists a model user per role and every account with the requirements it tests. The older per-requirement seed scripts still use the previous demo emails; prefer this seed.

For a populated schedule-review demonstration, follow [`server/REQUIREMENT_31_REVIEW.md`](server/REQUIREMENT_31_REVIEW.md). The [detailed reference](#detailed-implementation-reference) explains further seed prerequisites, permissions, dates, data migrations and feature edge cases.

## Contribute

Contributions are welcome, especially for the authorization gap, odd-credit offering policy, missing wallet/removal/swap integrations and browser test coverage listed above.

1. Read this guide and inspect the relevant client component, route, service, model and existing tests.
2. Open an issue describing the bug or proposed behavior, including the role, steps to reproduce and expected/actual result. Use fake data and remove credentials from logs/screenshots.
3. Create a focused branch, such as `codex/fix-offering-authorization`, and follow the surrounding code style. Keep server authorization and session ownership checks alongside UI changes.
4. Run `npm run build` and the tests appropriate to the changed feature. For database changes, use isolated test databases and review migration impact; do not reseed shared data casually.
5. Submit a pull request with the problem, resulting behavior, linked requirement/issue, test commands/results and screenshots for visible UI changes. Update this README when setup or API behavior changes.

Do not commit `server/.env`, real credentials, personal student records or generated dependency/build directories. The repository has no project license declaration yet; clarify contribution/distribution terms with its maintainers before reusing the project elsewhere.

## Credits

The project is maintained by the **ClassRoyale team** in the [Advanced Computer Lab 2026 repository](https://github.com/Advanced-Computer-Lab-2026/Batates). Git history records individual contributors. GUC and the course's scheduling/advising requirements provide the academic context. The README structure follows the template supplied with the coursework guidelines.

The following official references document technologies used in this repository and were consulted while checking this guide:

- [React Quick Start](https://react.dev/learn): component and hook concepts.
- [Express documentation](https://expressjs.com/): API routing and middleware.
- [Mongoose documentation](https://mongoosejs.com/docs/): schemas and MongoDB data access; use documentation for the project's installed major version when implementing changes.
- [Node.js test runner documentation](https://nodejs.org/api/test.html): the native testing tools used here.

Additional dependency maintainers are credited through the technology/license tables and their installed package notices. The repository does not currently contain a verified list of tutorials, copied examples or YouTube videos used during original development. **Before submission, team members should add the exact titles/URLs and what they used from every such source, including YouTube videos.** These documentation links do not substitute for undisclosed development sources, and no unverified tutorial attribution is claimed here.

## License

**Project license: not yet declared.** There is no project `LICENSE` file or license field in the workspace package manifests. This README does not assign a license on behalf of the authors. The maintainers must select and include the actual project license before claiming MIT/Apache terms or granting reuse rights; public visibility alone does not provide a declared open-source license.

Direct dependency licenses were checked from installed package metadata during this review:

| Dependency | Declared license |
| --- | --- |
| React, React DOM, Vite, React plugin, Express, Mongoose | MIT |
| `connect-mongo`, `express-session`, `cors`, `express-rate-limit`, ExcelJS, PDFKit, `concurrently` | MIT |
| `dotenv` | BSD-2-Clause |
| `bcryptjs` | BSD-3-Clause |
| Nodemailer | MIT-0 |
| Lucide React | ISC, with MIT notices for icons derived from Feather |

Keep the applicable license/copyright notices when distributing third-party code. Transitive packages can carry additional terms; review the lockfile and bundled license files for the versions you distribute. These dependency licenses do not license ClassRoyale's own code. No Stripe package/integration is present, so the rubric's Stripe example is not claimed as a project dependency.

## Detailed implementation reference

The following notes preserve the existing feature contracts, development fixtures and migration guidance. The sections above provide the template-aligned overview; these notes provide deeper operational detail.

### Local test accounts

To redistribute existing test offering groups across Sunday–Thursday, run `npm.cmd run seed:timetables --workspace=server` to preview, then `npm.cmd run seed:timetables --workspace=server -- --apply`. The planner balances weekdays and rotates four daytime blocks (08:00–17:15), avoiding clashes for cohort groups, actual template/student selections, rooms and instructors. It preserves group identities, seat counts, course selections and publication state, and refreshes existing nonempty processed schedules and drafts in the same database transaction. It saves a JSON backup in the system temporary directory before applying and refuses production mode or an infeasible timetable. Run `npm.cmd run test:timetables --workspace=server` for planner checks. Standard schedule creation, publication and assignment also reject overlapping selected sessions and require a group for each offered session type.

The timetable migration creates every weekly meeting required by each offering and adds demo teaching assistants to balance the repeated teaching workload. Calendars and assignment previews show all meetings.

For requirement 31 review scenarios, run `npm.cmd run seed:requirement31 --workspace=server`, then `npm.cmd run verify:requirement31 --workspace=server`. Seven separate Advising Student accounts cover complete drafts marked by either staff role, missing lab, absent review mark, blocking validation, final processing and stale approval. They inherit the standard Advising Student test password. Advisors and Coordinators can edit group assignments and mark complete drafts ready from the weekly schedule page; Administrators remain read-only. See `server/REQUIREMENT_31_REVIEW.md` for fixes, IDs, emails and manual test steps. Existing scenarios are preserved on reruns; add `-- --reset` to restore the seven fixtures after testing.

With MongoDB running, set a temporary development password and seed the test users from the project root:

```powershell
$env:SEED_PASSWORD = "DevTestPass123!"
npm.cmd run seed --workspace=server
```

All seeded accounts use that password. The script creates active accounts for each role and one inactive student account. Passwords are stored as hashes. The script refuses to run when `NODE_ENV=production`; these fake accounts are for local development only. In Compass, refresh the `classroyale` database and open the `users` collection. Run the seed command again whenever you want to reset these accounts to the chosen test password.

To add a separate demo cohort, first seed the standard test accounts, then run `npm.cmd run seed:demo-cohort --workspace=server`. This creates 6 normal students, 5 advising students, 4 Advisors, and 2 Administrators, with student IDs and three course-history records per student. Accounts use `demo.*` email addresses and share the standard test account password. Rerunning refreshes the demo names, passwords, and formatted student IDs without duplicating academic records. When an active Coordinator account exists, the Advisors are also added to the active advisor roster without sending email.

Seed four basic Teaching Assistant accounts with `npm.cmd run seed:teaching-assistants --workspace=server`. They use `demo.ta.01@guc.edu.eg` through `demo.ta.04@guc.edu.eg`, have no special application actions, and share the standard test account password. A Coordinator can enter a TA's GUC email under **Administration → Advisors → Add advisor**. Adding them promotes the existing account to Advisor and adds them to the active advising roster without changing their name, email, password, or account history. On the next login, the account receives the Advisor interface.

Student IDs use a two-digit cohort prefix from `01`, `04`, `07`, …, `70` (prefix = `1 + 3x`, where `x` is an integer from 0 through 23), a hyphen, and a 4- or 5-digit student number. IDs are unique. After deployment, format existing student IDs once with `npm.cmd run format:student-ids --workspace=server`; this preserves IDs already matching the rule and assigns IDs to the others by major and current semester. The command refuses to run in production.

### Course import (requirement 128)

Administrators can import the existing flat CSV template or upload an XLSX workbook containing
`MET and DMET Curriculum` (a single-sheet course workbook also works). CSV exports of the curriculum
sheet use the same section layout: split course codes, repeated headers, semester headings,
`Total Hours`, and `Prerequisite 1`–`3`; `X` means no prerequisite. Credit hours accept every whole
number from 2 to 12, including 3, 5, 7, 9 and 11, in imports and catalogue forms.

For the curriculum layout, semester headings set the recommended semester and offering season
(odd semesters Winter, even semesters Spring). DMET-coded courses belong to the DMET
department (`faculty_major`) and all others to CSEN; common sections are included in both programmes
(`majors` = `CSEN;DMET`) and CSEN or DMET sections only in that major's programme. A course listed in
several sections is merged into one row with the union of the programmes. Courses default to core; HUMA and language courses use huma.
Language sections accept values such as `2 Hours` and default to semester 1 and all seasons.
Use the flat template to specify different metadata. Lecture/tutorial/lab hours are reference
columns; the catalogue stores Total Hours rather than an offering slot allocation.

The entire file is validated before upserting course codes. Placeholder codes, duplicates, invalid
totals and prerequisite errors block every row. The supplied reference workbook contains these
data issues and must be corrected before a successful import. Run
`npm.cmd run test:course-import --workspace=server` for parser, model and HTTP import tests.


Authentication endpoints include `POST /api/auth/login`, `POST /api/auth/logout`, and `GET /api/auth/me`. Sessions are stored in MongoDB and use an HTTP-only cookie. The login API expects existing seeded/database users; no signup endpoint is provided.

Signed-in users can open their own profile from the account menu. `GET /api/profile/me` resolves the profile only from the current session. Student fields live under `studentProfile`; non-student profiles omit those fields. To populate the existing demo students without changing their passwords, run `npm.cmd run seed:profiles --workspace=server`.

The Coordinator/Administrator student directory reports workflow status from completed schedule and draft actions, not from an unrestricted text field. Normal Students use **Schedule Assigned**, **Swap Request Open**, **Swap Completed**, **Swap Withdrawn**, or **Swap Expired**. Advising Students use **Not Started**, **Draft**, **Ready for Student Review**, **Change Request Pending**, **Pending Approval**, **Awaiting Payment Choice**, **Deferred to Next Installment**, **Ready to Process**, **Processed**, or **Reopened**. The `User` model validates statuses against the student's role. Normalize existing records with `npm.cmd run migrate:workflow-statuses --workspace=server`; statuses are derived from assigned/processed schedules and active advising drafts, while unsupported or stale values are replaced with the correct initial/derived status. Blocking step is also derived from the current workflow status and is not an independently stored student value: an assigned/processed schedule has no blocking step, swap or change requests await confirmation, drafts require completion, review states require student/advisor action, and processing/payment states identify that pending action. Normal Students without a completed schedule or recorded swap action have no workflow status yet, rather than receiving a fabricated one. Advisors do not have a student-directory status-edit endpoint.

Signed-in users can open recent notifications from the bell or view all notifications on the notifications page. `GET /api/notifications?limit=5` returns the recent list; `GET /api/notifications` returns all of the signed-in user's notifications; `PATCH /api/notifications/:notificationId/read-state` changes one notification's read state. Notification queries and updates are scoped to the active session. Seed local demo notifications with `npm.cmd run seed:notifications --workspace=server`; this command preserves existing read states.

### Advisor membership (requirements 11–13)

Coordinators can open **Administration → Advisors**, between Student directory and Standard schedules, and choose **Add advisor**. Enter an existing Advisor's `@guc.edu.eg` email; the stored full name appears automatically before adding. Unknown accounts, incorrect roles, ineligible inactive accounts and duplicate memberships cannot be added. Accounts and credentials must already exist; this flow does not create login accounts.

The Coordinator-only API exposes `GET /api/advisors`, `GET /api/advisors/lookup?email=...`, `POST /api/advisors`, and `PATCH /api/advisors/remove`. Both mutations accept `{ "email": "advisor@guc.edu.eg" }`. Membership lives in `advisor_memberships` and records each adding/removing Coordinator and time. Existing Advisor accounts and seeded assignments do not automatically become roster memberships; add them through this flow.

Choose **Remove by email**, or **Remove** on an Advisor's row, to look up their name and confirm removal. The confirmation shows their assigned advising-student count. Removal changes the account role to Teaching Assistant, keeps the account active for login, removes the account from active Advisor lists, and clears its assigned-advisor reference from every Advising Student. Student schedules, Advisor identity, and historical assignment/action records remain stored. Re-adding a previously removed Advisor promotes the same active TA account back to Advisor and restores roster membership. Students are automatically reassigned to that Advisor only if they have remained unassigned since removal; students assigned to another Advisor are never overwritten. Assignment versions enforce this condition even if a student was reassigned and later became unassigned again.

Every successful addition or removal sends the Advisor a membership email using the existing SMTP configuration. Delivery status is stored in the same history entry as the membership change. A mail failure does not undo the change: **Membership emails awaiting delivery** displays pending/failed messages, including removal messages, with **Retry email** and **Refresh emails** actions. Coordinator-only endpoints are `GET /api/advisors/email-notifications` and `POST /api/advisors/email-notifications/:eventId/retry`. Already-sent emails and duplicate membership requests do not send again; concurrent retry attempts share an atomic delivery claim. After an interrupted send, a claim can be retried after one minute. Retries are explicit, not a background job. SMTP acceptance is recorded as sent; it does not prove inbox delivery, and a process interruption after SMTP acceptance but before saving can require a resend with the same Message-ID.

Password-reset codes are sent to the GUC email entered by the user and matched to the active account. Advisor membership notifications are sent to the Advisor's registered GUC email and greet the Advisor by their stored name. `MAIL_FROM` and the SMTP settings configure the sender and transport only; they do not replace the recipient. Automated tests capture mail without contacting an SMTP server.

Run `npm.cmd run test:advisors --workspace=server` to run the integration tests against an isolated temporary database on the MongoDB deployment configured in `server/.env`. Tests do not modify the application database.

### Advisor assignment (requirement 14)

As a Coordinator, open **Administration → Student directory → View** on an Advising Student. **Advisor assignment** displays the current Advisor's name and email, lets you select an active account on the advising roster, and provides **Assign advisor** or **Reassign advisor**. Add eligible Advisors through the Advisors tab first. Normal Students and Administrators do not receive assignment controls. The directory's Advisor column updates after saving.

Assignment history records the previous Advisor, new Advisor, acting Coordinator and timestamp, with name/email snapshots. Updating the current Advisor and appending history are one atomic student-document update. Only `studentProfile.assignedAdvisor` changes within the profile: schedules, workflow state, requests, plans and historical authorship are preserved. Existing profile views resolve the new Advisor automatically. Legacy assignments are supported; their previous Advisor is recorded on the first change, but earlier unrecorded dates/actions cannot be reconstructed.

Coordinator-only endpoints are `GET /api/students/:id/advisor-history` (newest first) and `PATCH /api/students/:id/advisor`. The mutation accepts `{ "advisorId": "...", "expectedAdvisorId": null, "expectedAssignmentVersion": 0 }`. Use the current Advisor ID (or null) and version from `GET /api/students/:id`. Conflicting changes return 409; **Reload student details** refreshes the current assignment before trying again. Choosing the same Advisor is a no-op. The shared advisor integration command above also checks assignment permissions, eligibility, preservation, concurrency, legacy records and the student's profile.

### Student views assigned advisor (requirement 15)

As an Advising Student, open the account menu and choose **Profile**. **Student information** displays **Advisor name** and **Advisor GUC email**; the email is a mail link. Unassigned students see **No advisor assigned yet**. Opening the profile fetches the current assignment; use **Refresh profile** to see a Coordinator's reassignment while already viewing the page.

The existing `GET /api/profile/me` endpoint resolves identity from the active session and returns only the current user's profile. Student-supplied IDs cannot select another student's advisor. No additional account, roster membership or assignment history is exposed to the student. The advisor integration tests cover unassigned students, assignment and reassignment details, authentication and session ownership.

### Advisor's advising-student list (requirement 50)

As an Advisor with active advising membership, open **Account menu → Advising students**. The list includes all Advising Students, including other Advisors' students, unassigned students and inactive student accounts; Normal Students are excluded. It shows full name, GUC email, academic student ID (including IDs such as `64-12345`), major, semester, assigned Advisor's name/email, workflow status, blocking step and last update time. **Refresh list** fetches current assignment and workflow data.

`GET /api/advising-students` requires an active Advisor account and active advising membership. It returns a summary only, without credentials, schedules or private plan/history data. Workflow status and blocking step are derived by the same server-side workflow projection used by the Coordinator/Administrator directory; neither directory calculates new transitions or lets staff overwrite status. Missing status is **Not available**, missing assignment is **Not assigned**, and a status with no pending action has no blocking step. The list does not restrict results to the signed-in Advisor's students. Search, combined filters and opening advising details belong to requirements 51–53.

Run the shared `test:advisors` command to verify directory authorization, cross-Advisor visibility, required fields, missing data, refresh behavior and membership revocation alongside requirements 11–15.

### Advisor searches advising students (requirement 51)

On **Advising students**, enter an academic student ID (for example `64-12345`), full name or GUC email, then click **Search** or press Enter. Partial and case-insensitive matching covers all Advising Students, including students assigned to other Advisors and unassigned students. It never includes Normal Students. Results retain the directory's Advisor and workflow columns; **Refresh list** keeps the applied search. **Clear search** restores the full list. Empty results provide a clear message.

The directory endpoint accepts `?search=...` (up to 200 characters). Blank/whitespace input returns the full list. Search uses the stored academic student ID, not MongoDB's internal ID, and treats regex punctuation as literal text. No strict ID-format restriction is imposed because the workbook's `XX-XXXX` label and `64-12345` example differ. Combined filters and opening advising details remain requirements 52–53.

### Combined advising-student filters (requirement 52)

Choose **Advisor**, **Major**, **Advising reason**, **Schedule status** and/or **Pending-request type**, then click **Apply search and filters**. All active selections and search are combined using AND. The Advisor dropdown supports **My assigned students**, any listed Advisor (including removed Advisors with current assignments), and **Unassigned students**. No selection restricts the list to the signed-in Advisor by default. **Clear search** keeps applied filters; **Clear all search and filters** clears both the search and all filters. Refresh retains applied selections.

`GET /api/advising-students/filter-options` returns options across the full advising population, not just the current results. The directory accepts `advisor` (User ID, `me`, or `unassigned`), `major`, `advisingReason`, `workflowStatus` and `pendingRequestType`. Major and status use exact stored values. Reasons use `studentProfile.advisingReasons`, an array with `probation`, `failed_courses`, `unattended_courses`, `undeclared_major` and/or `transfer`, following requirement 59's comments. Missing reasons are not inferred from academic-standing text.

Pending-request filtering uses the new `AdvisingRequest` summary model in `advising_requests`: `student`, `type`, `status`, `sourceModel`, `sourceId`. Types are `slot_change`, `mandatory_course_removal`, `extra_credit_hours`, `graduation_plan`, and `exit_exam`. Only `status: 'pending'` matches; terminal statuses are `approved`, `rejected`, `withdrawn`, and `expired`. The unique source identity prevents duplicate projections, and each student appears once even with multiple matching requests. Private graduation-plan drafts must not enter this shared projection. No request content or authorship is exposed by the directory.

**Integration dependency:** this repo has no request-creation workflows yet. Their future implementations must upsert this projection from an actual submitted request and update it on every decision/withdrawal/expiry. The reason field must likewise be populated by the academic/advising data producer. Legacy students without these records remain visible in the unfiltered list but cannot match reason/pending-type filters. Missing request data does not establish that a student has no pending requests; consequently there is no inferred “no pending requests” filter. The integration tests supply explicit reason and request records to verify all five filters, combinations, clearing, cross-Advisor access and request lifecycle changes without modifying the application DB.

### Open advising-student details (requirement 53)

On **Advising students**, click **View details** on any result, including a student assigned to another Advisor or an unassigned student. The page shows identity, academic student ID, major, current semester, academic standing, advising reasons, calculated credit-hour allowance, schedule status, bachelor-project eligibility, assigned Advisor's name/email, blocking step and last update time. When available, the **Last processed schedule** shows the recorded term, processing date, group, courses, credit hours and component slots. It is a processed snapshot, not an unfinished draft or a transcript. Missing data is stated explicitly.

**Back to results** restores the retained list, applied search/filters and unsaved input selections, with scroll position and keyboard focus returned to the student's button. **Refresh details** reloads the selected student. Detail loading uses cancellation when leaving or changing students, and errors preserve the Back action.

`GET /api/advising-students/:id` uses the same active Advisor-account and membership checks as the list and requires an Advising Student target. Access does not depend on current assignment. The response explicitly selects and maps permitted fields, excluding credentials, assignment-change history, request content, private plans and internal schedule metadata. There are no reassignment, status-change or request-decision controls here; their independent authorization rules continue to apply.

Requirement 59's read-only overview is also shown to Coordinators and Administrators in **Administration → Student directory → View**. The normal semester allowance is 34 hours for semesters 3–4, 30 for 5–6, 28 for 7 and 24 from semester 8 onward. A GPA of 3.70 or higher reduces that allowance by 25%, rounded up, and the page explicitly says probation students cannot receive an increase. GPA follows the academic-history calculation. Bachelor-project eligibility requires all catalogued courses from semesters 1–6 and every English course, including RPW, to be passed, except that one or two failed semester 1–6 courses are allowed. Missing/current/unattended courses are not treated as permitted failures. If the major or required curriculum is unavailable, eligibility is shown as unavailable rather than guessed. The overview tests run with `node --test server/test/advisingStudentOverview.test.js server/test/advisingStudents.test.js`; they cover the allowance bands, probation rounding/restriction, eligibility exceptions, English/RPW and all three staff roles.

### Bachelor-project scheduling (requirement 60)

In an existing open advising draft, an Advisor with active advising membership or a Coordinator can select **Winter** or **Spring** for an eligible student's bachelor project. Eligibility is recalculated from academic history when loading and saving; a student who is not eligible cannot add the project. The project is stored separately from course offerings, so it does not invent a catalogue course or consume course credit hours. It appears on the staff/student schedule view and participates in the draft fingerprint and review invalidation.

The schedule may include at most four other courses with the project, including at most two core and two humanities courses. The extra-hours approval and payment workflow referenced by the requirement's comment does not currently exist in this repository. Therefore the project cannot be selected while a humanities course is in the draft, and schedule review is blocked if a humanities course is added later; the backend does not treat an unapproved or unpaid course as allowed. The requirement's named humanities include German courses, Seminar, Introduction to Management and Project Management. A future extra-hours workflow must make the approved and paid hours available before humanities can be enabled here.

Run `npm.cmd run test:bachelor-project --workspace=server` with the MongoDB deployment configured by `MONGODB_URI` in `server/.env`; it uses an isolated temporary database. It covers eligibility and season selection, Advisor/Coordinator authorization, stale revisions, review invalidation, the four-course/core/humanities limits, and blocking unpaid humanities. Manual testing requires an existing open draft, an eligible Advising Student with completed semester 1–6 and English/RPW history, and an Advisor or Coordinator account; no shared-database users or records are seeded.

The academic-history/transcript, scheduling-preference and graduation-plan pages remain separate and keep their own role, assignment and creator-privacy rules. The shared requirement 53 integration tests verify cross-Advisor opening, prohibited targets and callers, missing information, processed schedules, private-field exclusion, read-only behavior and membership revocation.

### Academic history (requirement 54)

An Advising Student opens **Account menu → Academic history** and sees only their own history. An Advisor with active advising membership opens **Advising students → View details → View academic history**; **Back to advising details** returns to the same student, and **Back to results** still restores the list. A Coordinator opens **Administration → Student directory → View** on an Advising Student and chooses **View academic history**. Normal Students and Administrators have no entry point. The page shows the assigned Advisor's name and email, major, GPA, completed hours and current semester, followed by **Completed courses** (with grade and a Passed/Failed result), **Current courses** and **Remaining courses** (credit hours, prerequisites, offering seasons and recommended semester). Missing data is stated explicitly, and **Refresh** reloads it.

`GET /api/academic-history/me` is for the `advising_student` role only and resolves the student from the active session; it never accepts an ID from the client. `GET /api/academic-history/students/:id` requires a Coordinator, or an Advisor who passes the shared `requireRole('advisor', ...)` membership check. Access does not depend on assignment, and inactive advising students remain viewable, as in requirement 50. An invalid ID or a target that is not an Advising Student returns 404 `Advising student not found.` Other roles receive 403 and signed-out callers 401. Both endpoints return `{ academicHistory: { student, summary, programMajor, completed, current, remaining } }` with explicitly mapped fields only: no credentials, assignment history, schedules or raw documents.

Records live in the new `academic_records` collection (`server/src/models/AcademicRecord.js`); the User model is unchanged. Each document is one attempt of one course: `student`, `course`, snapshots `courseCode`, `courseName` and `creditHours`, optional `term` plus `termName`, `status` (`completed` or `current`) and `grade`. Grades use the GUC scale from 0.7 (best) to 5.0, are required for `completed` records and rejected on `current` ones. Academic history also reads enrolled courses from the student's processed schedule through the term’s last day. A recorded result or unattended attempt closes the matching enrollment for that course and term. Draft courses remain provisional. A results producer can update a current record with its final grade or record a completed attempt for the enrollment. Write through the model (`create`/`save`) so the grade rules are validated, set `term` when the Term exists, and always fill `termName` so ordering survives term edits. Completed courses are listed newest term first, using the linked term's start date, then a `Season Year` term name.

The rules are named constants in `server/src/services/academicHistoryService.js`. An attempt is passed when its grade is at most `PASSING_GRADE_MAX` (4.0). GPA is the credit-hour-weighted average of every completed attempt, including failed attempts and retakes, rounded to two decimals; it is `null` (shown as **Not available**) without completed attempts. Set `GPA_COUNTS_EVERY_ATTEMPT` to `false` to count only each course's latest attempt. Completed hours add the credit hours of passed courses, counting a course once even when it was passed more than once. Remaining courses are the catalogue courses of the student's program that are neither passed nor current, so a failed course remains; they are sorted by recommended semester, then code, and each prerequisite is flagged as passed or not.

The supported student majors are `CSEN` and `DMET` (`STUDENT_MAJORS` in `server/src/utils/majors.js`), matching the course catalogue's `faculty` values; the User profile, standard schedule template and course offering schemas validate against those values. A course's `faculty` is its owning department, and `Course.majors` lists every programme whose study plan includes it (shared courses list both; it defaults to the faculty). `programForMajor` and `programCourseFilter` in `server/src/services/academicHistoryService.js` resolve a student's major case-insensitively to the programme's courses. A missing major returns `programMajor: null` and an empty remaining list, and the page says the remaining courses cannot be determined.

Seed demo data for `advising.student@student.guc.edu.eg` with `npm.cmd run seed:academic-history --workspace=server` after the account seed. It adds completed records (including a failed attempt and its retake) and current records, and inserts a few demo CSEN and DMET courses only when their codes are missing; existing courses, records and users are never modified, and the script refuses to run in production. Run `npm.cmd run test:academic-history --workspace=server` with the MongoDB deployment configured by `MONGODB_URI` in `server/.env`; like the advisor tests it uses a uniquely named temporary database. It covers own access, cross-student refusal, Advisor membership, Coordinator access, prohibited callers and targets, GPA and completed hours with a failed and a retaken course, remaining-course rules, empty histories, private-field exclusion and record validation.

### Transcripts (requirement 55)

Every role reaches transcripts from the academic-history page of requirement 54 by choosing **View transcripts**: an Advising Student through **Account menu → Academic history**, an Advisor through **Advising students → View details → View academic history**, and a Coordinator through **Administration → Student directory → View → View academic history**. The page lists the student's attended academic years in an **Academic year** select, newest first, and opens the most recent one; a student without results sees **No transcripts available yet**. Each transcript shows the student's name, ID and major, then one block per attended term in Winter, Spring, Summer order. A block lists the regular results (course code, name, credit hours, grade and a Passed/Failed result), **First makeup** and **Second makeup** tables only where the student sat one, and the term's totals; the academic year's totals close the page. Choose a **Semester** to view its results and totals, or **Full academic year** to see all attended terms and the year totals. **Refresh** reloads the transcript and **Back to academic history** returns to the history page.

The endpoints extend the requirement 54 router and reuse its access rules unchanged. `GET /api/academic-history/me/transcripts` returns `{ years: [...] }` and `GET /api/academic-history/me/transcripts/:academicYear` returns `{ transcript }`; both are for the `advising_student` role only and resolve the student from the active session, never from a client-supplied ID. `GET /api/academic-history/students/:id/transcripts` and `GET /api/academic-history/students/:id/transcripts/:academicYear` require a Coordinator, or an Advisor with active advising membership, and an Advising Student target; any other target or an invalid ID returns 404 `Advising student not found.` The academic year must look like `2025-2026` with the second year one above the first, otherwise 400. A valid year without results returns 404 `No transcript for this academic year.` Other roles receive 403 and signed-out callers 401. A transcript is `{ student: { fullName, studentId, major }, academicYear, seasons, totals }`; each season has `season`, `termName`, `regular`, `totals`, and `firstMakeup` / `secondMakeup` only when they have results. Fields are mapped explicitly, without credentials, emails, internal IDs or raw documents.

The academic-year rule is the single helper `academicYearFor` in `server/src/services/academicHistoryService.js`: Winter Y belongs to `Y-(Y+1)`, while Spring Y and Summer Y belong to `(Y-1)-Y`. Winter 2025, Spring 2026 and Summer 2026 therefore form `2025-2026`, and Spring 2025 belongs to `2024-2025`. Season and year come from the record's linked Term, falling back to a `Season Year` term name such as `Winter 2025`. Records whose season and year cannot be determined this way are excluded from transcripts and from the year list, although they still appear in the academic history. Only `completed` records appear; current courses have no result yet and do not make a year attended.

`academic_records` gained an `examPeriod` field: `regular` (the default), `first_makeup` or `second_makeup`. Documents written before the field existed are read as `regular`, so requirement 54 results for existing data are unchanged. **Integration dependency:** a future results producer should write the term's exam result as `regular`, and insert each makeup result as a new `completed` record with the same `course`, the `term`/`termName` of the term whose makeup it is, and the matching `examPeriod`; it should not overwrite the regular record. A makeup is one more attempt under the requirement 54 rules: every result counts in the credit-hour-weighted GPA (unless `GPA_COUNTS_EVERY_ATTEMPT` is changed), and a course passed in a makeup counts once toward completed hours and leaves the remaining list. Transcript totals use the same constants: GPA covers every result in the term or year, credit hours attempted count each course once per term however often it was examined, and credit hours earned count each passed course once. The academic-history list shows makeup attempts as additional completed rows.

`npm.cmd run seed:academic-history --workspace=server` now also gives the demo Advising Student a Spring 2025 course that is failed in the regular exam and the first makeup and passed in the second makeup. The demo data spans `2023-2024` (Winter, Spring and Summer) and `2024-2025`; the script stays idempotent, treats records seeded before `examPeriod` as regular, and does not create terms. Run `npm.cmd run test:transcripts --workspace=server` with the MongoDB deployment configured by `MONGODB_URI` in `server/.env`; it uses a uniquely named temporary database and covers access for every role, the attended-year list, the Winter/Spring boundary, makeup sections, exclusion of current and undated records, totals and GPA, invalid and unattended years, private-field exclusion and the unchanged requirement 54 response. Run `test:academic-history` alongside it.

### Transcript PDF download (requirement 56)

On the transcript page of requirement 55, choose an **Academic year**, select the full year or an attended **Semester**, and click **Download PDF**. An Advising Student reaches it through **Account menu → Academic history → View transcripts**, an Advisor through **Advising students → View details → View academic history → View transcripts**, and a Coordinator through **Administration → Student directory → View → View academic history → View transcripts**. The button is enabled only while a transcript is displayed, shows **Preparing PDF…** while the file is produced, and saves `transcript-<student ID>-<academic year>.pdf` for the full year or `transcript-<student ID>-<academic year>-<season>.pdf` for a semester. A failure is shown beside the button.

`GET /api/academic-history/me/transcripts/:academicYear/pdf` is for the `advising_student` role only and always produces the session user's transcript; it never accepts a student ID from the client. `GET /api/academic-history/students/:id/transcripts/:academicYear/pdf` requires a Coordinator, or an Advisor with active advising membership, and an Advising Student target. Both accept an optional `season` query parameter (Winter, Spring or Summer). An unknown season returns 400 and a semester without results returns 404. Both routes run the same year validation and student lookup as the JSON transcript routes, so every refusal is the same JSON response: 400 for an invalid academic year, 404 `Advising student not found.` or `No transcript for this academic year.`, 403 for other roles and 401 when signed out. Success returns `Content-Type: application/pdf`, `Content-Disposition: attachment` with the file name reduced to letters, digits, `-` and `_` (a missing student ID becomes `student`), and `Cache-Control: no-store`.

The PDF is generated on the server by `server/src/services/transcriptPdfService.js` from exactly the object the transcript screen displays, so both always agree: the student's name, academic ID and major, the academic year, each attended term in Winter, Spring, Summer order with its results, **First makeup** and **Second makeup** tables only where present, and the totals computed by the transcript builder. A semester PDF contains only that semester’s results and totals. The full-year PDF includes all attended semesters and the year totals. Nothing is recalculated and no email, internal ID or other field is added. The file is rendered completely in memory before the response starts, so a rendering failure is a JSON error rather than a broken download. The portal requests `application/json`, decodes the returned PDF data and saves an `application/pdf` file with the supplied filename. Direct downloads receive the PDF attachment. Pages are A4 with repeated table headers on page breaks, `Page X of Y`, and the generation time in Cairo time.

Every copy is marked **Unofficial copy**: it is an advising aid, not a certified university transcript. The server workspace gains one dependency, `pdfkit`, installed by the normal `npm install`. The PDF uses pdfkit's built-in Helvetica fonts, which cover Latin characters only; names in other scripts, such as Arabic, will not print correctly until a font file is embedded. Missing values print as `—`.

Run `npm.cmd run test:transcript-pdf --workspace=server`. Its rendering tests need no database; the route tests need the MongoDB deployment configured by `MONGODB_URI` in `server/.env` and use a uniquely named temporary database. They cover own download, cross-student refusal, Advisor membership, Coordinator access, prohibited callers and targets, response headers and file names, the PDF signature, invalid and unattended years answered as JSON, and the unchanged requirement 55 routes. Run `test:academic-history` and `test:transcripts` alongside it.

### Scheduling preferences (requirement 57)

As an Advising Student, open **Account menu → Scheduling preferences**. Choose a **Term**; the page opens on the term that is still open for advising and shows **Open until** the deadline date **, 23:59 (Cairo time)**, or **The advising deadline has passed — view only**. Use **Add preference** to pick a type and its details, drag a preference by its three-line handle to change its rank (priority 1 is the most important), use the pencil to edit a preference and choose **Apply changes**, **Remove** what you no longer want, optionally write a note of up to 500 characters, then **Save preferences**. The page confirms the save and shows the **Last updated** time. If the preferences were changed in another tab or the deadline passed meanwhile, the save is refused with the reason and a **Reload preferences** button. After the deadline the saved set stays visible but cannot be edited. Other roles have no menu item.

All endpoints are under `/api/scheduling-preferences`, require the `advising_student` role (every other role receives 403, signed-out callers 401) and always act on the session user: no route accepts a student ID, so a student can only ever read and write their own preferences. `GET /me/terms` lists the terms that have not ended, newest first, as `{ id, name, advisingDeadline, isOpen, hasPreferences }`. `GET /me/terms/:termId` returns `{ term, isOpen, preferences, options }`: `preferences` is `null` or `{ items, note, version, submittedAt, updatedAt }` with items ordered by rank, and `options` holds the selected term's offerings with their groups (course code and name, group type and number, day and times; no capacity, assigned counts, rooms or instructors). Offerings are published automatically when created. `PUT /me/terms/:termId` takes `{ items, note, expectedVersion }` and creates or replaces the whole set in one atomic update. Send `expectedVersion: 0` for the first save and the returned `version` afterwards. It answers 400 with `fieldErrors` for invalid input (`items` for the list, `items.<index>` for one item, `note`), 404 `Term not found.` for an invalid, unknown or ended term, 409 `The advising deadline for this term has passed. Preferences can no longer be changed.` and 409 `Your preferences were changed elsewhere. Reload and try again.` for a stale version. There is no delete endpoint: saving an empty list with an empty note clears the preferences while the term is open.

The deadline rule is the single helper `isAdvisingOpen(term, now)` in `server/src/services/advisingDeadlineService.js`. Preferences can be created or changed up to and including the term's advising-deadline date, that is until 23:59:59 Cairo time on that date, and are read-only from Cairo midnight. The current Cairo date is computed with `Intl` and the `Africa/Cairo` time zone, so Egypt's daylight saving time is followed without a hard-coded offset. A term stops being listed once its end date has passed in Cairo.

Preferences live in the new `scheduling_preferences` collection, one document per student and term (unique index), with a `version` for concurrent edits. Each of the at most 20 items has a `type` and a `rank`: `prefer_day`, `avoid_day` and `day_off` need a `day`; `prefer_time_range` and `avoid_time_range` need `startTime` and `endTime` as 24-hour `HH:MM` with the start before the end, and an optional `day` (none means any day); `preferred_group` needs a `courseOffering`, `groupType` (`Lecture`, `Tutorial` or `Lab`) and `groupNumber`. Days are the teaching days Saturday to Thursday. Ranks must be exactly 1..N without gaps or duplicates, and the server stores the list in that order. The same item cannot be listed twice. Contradictions are refused on the lower-priority item: a day both preferred and avoided, a day off that is also a preferred day or carries a preferred time range, and a preferred and an avoided time range that overlap on the same day (a range for any day clashes with every day). A preferred group must exist on an offering of the same term; its course code and name are resolved and stored by the server, and names sent by the client are ignored.

**Not guaranteed.** Preferences are optional wishes that help the Advisor; they are never a booking. Saving them changes nothing else: not the schedule status, the processed schedule, any course offering, capacity or assigned count. Any future scheduling module must apply them only after mandatory courses, prerequisites, course offerings, capacity, timetable-clash rules, credit-hour limits and approved extra-hour rules are satisfied, in rank order where possible, and must never let a preference override one of those rules. A preferred group that is later removed, changed or full simply cannot be honoured. The page states this to the student above the form.

Seed demo data with `npm.cmd run seed:scheduling-preferences --workspace=server` after the account seed. It uses a term whose advising deadline has not passed, or adds a demo term after all existing terms when there is none, makes sure that term has one published course offering (creating one for a catalogue course without an offering in that term, never modifying existing offerings), and gives `advising.student@student.guc.edu.eg` a ranked sample set with one item of each type and a note. Existing preferences are preserved and the script refuses to run in production. Run `npm.cmd run test:scheduling-preferences --workspace=server`; the deadline and validation tests need no database, and the route tests need the MongoDB deployment configured by `MONGODB_URI` in `server/.env` and use a uniquely named temporary database. They cover access for every role, own-data-only access, create and update, the unique student-and-term rule, version conflicts, the Cairo deadline boundary in summer and winter time, every validation and contradiction rule, preferred-group checks, the absence of side effects and private-field exclusion.

### Staff view of scheduling preferences (requirement 58)

An Advisor with active advising membership opens **Advising students → View details → View scheduling preferences**; **Back to advising details** returns to the same student and **Back to results** still restores the list. A Coordinator opens **Administration → Student directory → View** on an Advising Student and chooses **View scheduling preferences**. Normal Students and Administrators have no entry point. The panel opens on the term whose preferences were updated most recently, or the term open for advising when nothing was submitted, and a **Term** select shows which terms have a submission. It lists the preferences in priority order (1 is the highest) with their type, the student's note, the **Submitted** date and the **Last updated** time in Cairo time, and whether the student can still change them. A preferred group that was unpublished, moved to another term or removed since it was saved is marked **No longer available**. **Refresh** fetches the latest submission. There are no edit controls.

The routes are read-only and live under the existing mount: `GET /api/scheduling-preferences/students/:id/terms` returns the terms with a submission plus the current and upcoming terms, newest first, as `{ id, name, advisingDeadline, isOpen, hasPreferences, updatedAt }`, and `GET /api/scheduling-preferences/students/:id/terms/:termId` returns `{ student: { fullName, studentId, major }, term, isOpen, preferences }`. `preferences` is `null` when nothing was submitted (or the student cleared the set), otherwise `{ items, note, submittedAt, updatedAt }` with items in rank order and `currentlyAvailable` on preferred-group items. The edit `version`, offering IDs and every other user field are left out. Both require a Coordinator, or an Advisor who passes the shared membership check; as in requirement 53, access does not depend on assignment and inactive advising students remain viewable. A target that is not an Advising Student, an invalid ID or an unknown term returns 404; other roles receive 403, including an Advising Student asking for their own ID, and signed-out callers 401. Past terms stay readable. No staff write route exists: any other method or path under `/students` answers 404, and the student routes of requirement 57 keep refusing staff. Viewing writes nothing. Both sets of routes share one serializer, `server/src/services/schedulingPreferenceSerializer.js`.

**Satisfy when feasible; the rules always win.** The panel states this permanently: preferences are information for the person building the schedule. Mandatory courses, prerequisites, course offerings, capacity, timetable-clash rules, credit-hour limits and approved extra-hour rules always take priority, and nothing in this feature applies a preference automatically or changes scheduling validation. `currentlyAvailable` is a hint, not a capacity or clash check. A student who submitted no preferences is shown as such and can still receive a schedule; the empty state says so.

Open draft creation displays the selected term's submitted preferences and note, or explicitly states that no preferences were submitted. See requirement 62 below. Preferences remain read-only and do not alter any scheduling rules.

Run `npm.cmd run test:staff-scheduling-preferences --workspace=server` with the MongoDB deployment configured by `MONGODB_URI` in `server/.env`; it uses a uniquely named temporary database. It covers access for every role and target, rank order, note and timestamps, the hidden version, students without preferences, `currentlyAvailable`, the absence of write routes and side effects, updates becoming visible, and reading after the deadline. Run `test:scheduling-preferences` alongside it.

### Mandatory-course candidates (requirement 61)

An Advisor with active advising membership opens **Advising students → View details → View mandatory-course candidates**; **Back to advising details** returns to the same student and **Back to results** still restores the list. A Coordinator opens **Administration → Student directory → View** on an Advising Student and chooses **View mandatory-course candidates**. Normal Students, Advising Students and Administrators have no entry point. The page states the rule, shows the total (**N mandatory courses · X credit hours**) and two tables. **Mandatory courses** lists code, name, credit hours, **Failed** / **Unattended** reason badges, an **In progress** badge when the student is taking the course now, the last attempt (term and grade, or **Absent**), the number of attempts, prerequisites marked met or not met, and offering seasons. **Removal approved (not mandatory)** lists code, name, approval date, approver and reason. The Coordinator view is read-only; the Advisor view also offers requirement 64's removal-request form. **Refresh** only reloads.

`GET /api/mandatory-candidates/students/:id` requires a Coordinator, or an Advisor who passes the shared membership check; as in requirement 53, access does not depend on assignment and inactive advising students remain viewable. A target that is not an Advising Student, or an invalid ID, returns 404 `Advising student not found.` Administrators, Normal Students and Advising Students (also for their own ID) receive 403 and signed-out callers 401. The response is `{ student: { fullName, studentId, major }, mandatory, removalApproved, totals }` with explicitly mapped fields; each course has `courseCode`, `courseName`, `creditHours`, `reasons`, `lastAttempt { termName, grade, status }`, `attemptsCount`, `prerequisites [{ code, passed }]`, `offeringSeasons`, `currentlyEnrolled` and `inCatalogue`, and removal-approved courses add `removal { approvedAt, approvedBy { fullName, role }, reason }`. No emails, internal IDs or other user fields are returned. The candidate API itself remains read-only: every other method or path under `/api/mandatory-candidates` answers 404, and reading changes nothing.

The rules are one function, `buildMandatoryCandidates` in `server/src/services/mandatoryCandidatesService.js`, using the passing threshold of requirement 54 and the term order of requirement 55. A course is a **failed** candidate when it has a completed attempt above the passing threshold and no later passing attempt, and an **unattended** candidate when it has an `unattended` record and no later passing attempt; a course that is both appears once with both reasons. "Later" follows the academic year, then Winter, Spring, Summer, and within one term a makeup exam is later than the exam it makes up for, so a pass in a makeup clears that term's failure. A course failed and then passed is not a candidate; a course passed and then failed in a later retake is. A passing attempt whose term cannot be determined, such as a transfer credit, clears the course. A course the student is taking now is still listed and flagged. Attempts count every completed or unattended record, makeup exams included. A candidate with an `approved` removal moves to the removal-approved list; a `revoked` removal leaves it mandatory. Courses are sorted by recommended semester, then code; a course deleted from the catalogue is still listed from its record snapshots with `inCatalogue: false`, after the others.

`academic_records.status` gained the value `unattended`: the student was registered for the course in a past term but did not attend it. Such a record has no grade and must carry its term, as a `term` reference or a `Season Year` `termName` such as `Winter 2025`. It appears nowhere in requirements 54–56 except that the course stays in the history's remaining list: it is not a completed or current course, does not affect GPA or completed hours, and is never on a transcript or its PDF. **Integration dependency:** the future registration or attendance producer should insert one `unattended` record per course and term the student did not attend, and should not also write a `completed` record for that term.

Approved removals live in the `mandatory_course_removals` collection (`server/src/models/MandatoryCourseRemoval.js`): `student`, `course`, `courseCode`, `status` (`approved` or `revoked`), `approvedBy { user, fullName, role }`, `approvedAt`, optional `reason` (up to 500 characters) and optional `sourceModel` / `sourceId`. A unique partial index allows one approval in force per student and course. Requirement 64 requests remain separate and pending; they do not create an approval. The Coordinator decision workflow must insert an `approved` document when a request is approved, linking its request in `sourceModel` / `sourceId`, and set the status to `revoked` (never delete) when the approval is withdrawn; a later approval is a new document. It should keep updating the `AdvisingRequest` projection of requirement 52 as before.

`npm.cmd run seed:academic-history --workspace=server` now also gives the demo Advising Student a failed course that was never passed (PHYS 202), an unattended course (ELCT 201) and a failed course whose removal is approved by `test.coordinator@guc.edu.eg` (CHEMP 102). It inserts missing catalogue courses with their total credits; an existing removal decision is preserved. Run `npm.cmd run test:mandatory-candidates --workspace=server` with the MongoDB deployment configured by `MONGODB_URI` in `server/.env`; it uses a uniquely named temporary database. It covers access for every role and target, every candidate rule above, approved and revoked removals, totals, deleted catalogue courses, record and removal validation, the absence of write routes and side effects, private-field exclusion, and that `unattended` records leave the requirement 54 history, the requirement 55 transcripts and the requirement 56 PDF responses unchanged. Run the requirement 54–58 test scripts alongside it.

### Open draft schedule creation (requirement 62)

An Advisor with active advising membership may create a draft only for the Advising Student assigned to that Advisor. The Advisor's detail page hides the creation action for students assigned elsewhere or not assigned to an Advisor. A Coordinator may create a draft for any active Advising Student from the student directory; the current data model does not assign Coordinators to individual students.

The creation panel lists available terms and marks whether preferences were submitted for each term. Selecting a term displays the student's ranked preferences and optional note before creation. If no preferences were submitted, the panel says so and still allows creation. If preferences cannot be loaded, creation stays disabled until the user retries, so submitted wishes are not silently omitted. Preferences are informational and are neither copied into the new schedule nor allowed to override mandatory courses, prerequisites, availability, capacity, timetable clashes, credit limits or other schedule validation.

`POST /api/student-schedule/students/:id/draft` accepts `{ termId }`. It creates an empty open draft for an active Advising Student with an existing term, rejects a second open draft, and responds 403 if an Advisor is not assigned to that student. Coordinators are authorized by role because the system has no per-student Coordinator assignment. Invalid student IDs return 400, invalid or inactive targets and unknown terms return 404, signed-out callers return 401, and other roles return 403.

Run `npm.cmd run test:draft-creation --workspace=server` with the MongoDB deployment configured by `MONGODB_URI` in `server/.env`; it uses a uniquely named temporary database and covers optional preferences, open-draft initialization, Advisor assignment, Coordinator access, authorization, invalid targets/terms and duplicate drafts.

### Mandatory-course selection (requirement 63)

An Advisor with active advising membership or a Coordinator opens an Advising Student's current draft schedule. The **Select mandatory courses** panel lists mandatory candidates, their attempt reasons, prerequisite status and eligibility for the draft's term. Staff select the candidates to include in this term before adding other courses. Selected mandatory courses count against the student's calculated credit-hour allowance; the server rejects an over-limit selection, an unavailable candidate or a stale draft revision. If the allowance is unknown, staff cannot save a non-empty selection. Deselecting a course already assigned to a group releases its seat in the same transaction. Saving changes invalidates schedule review approval.

The panel appears only for an existing open advising draft created under requirement 62. Legacy drafts that have not saved an explicit selection continue to require every mandatory candidate before review. After staff save a selection, only that selected subset is required for the current draft. The remaining candidates can be selected in a later term. The test does not require seed data: it creates a student with a calculable allowance, failed mandatory courses, one course with an unmet prerequisite, matching and non-matching offerings, and an open draft in a uniquely named temporary database.

Run `npm.cmd run test:mandatory-course-selection --workspace=server` with the MongoDB deployment configured by `MONGODB_URI` in `server/.env`. It tests staff authorization, eligibility, prerequisite and offering restrictions, the credit-hour limit, selection persistence, legacy review behavior, stale revisions and releasing a group seat when a course is deselected. For a manual UI test, use an Advisor or Coordinator account and an existing open draft for an Advising Student with mandatory candidates, a current semester and GPA that yield a known allowance, and published matching term offerings. This requirement does not add seed users or draft-creation behavior.

### Draft credit-hour summary (requirement 73)

Any Advisor with active advising membership or a Coordinator can view the four totals while building any Advising Student's open draft. The Draft review panel shows **Selected credit hours**, **Allowed credit hours**, **Approved extra hours in this selection**, and **Remaining credit hours**. This view does not depend on the student's assigned Advisor; Coordinators can view the summary for any Advising Student. Selected hours include all courses in the current draft; extra hours count only approved increases applicable to those selected courses. The displayed values use the same server-side calculation as draft validation and refresh after course assignments or mandatory-course selections are saved. If the student's allowance cannot be calculated, allowed and remaining hours are shown as **Not available**.

For a manual check, open an Advising Student's draft as an Advisor or Coordinator, note the four values, then save an assignment or mandatory-course selection and confirm the summary refreshes. Compare selected hours with the courses in the draft and remaining hours with allowed plus applicable extra hours minus selected hours.

### Saving an incomplete schedule draft (requirement 74)

An Advisor or Coordinator can save partial course-group assignments without marking the schedule ready or processing it. In **Weekly schedule → Draft review**, choose **Edit draft assignments**, make any partial assignments, and click **Save draft and continue later**. The open draft remains available from that student's **Weekly schedule**; saved assignments are loaded again when staff return. Missing required groups keep the draft incomplete and prevent review or processing, but do not prevent saving the draft.

Run `node --test server/test/studentSchedule.test.js` with the MongoDB test deployment configured. The schedule workflow test saves an incomplete assignment, reloads the draft, confirms the saved groups remain, and confirms the schedule is still a draft.

### Mandatory-course removal request (requirement 64)

An Advisor with active advising membership opens **Advising students → View details → View mandatory-course candidates** and chooses **Request removal** beside an eligible mandatory course. The Advisor selects an eligible predefined reason or chooses **Other** and enters a custom explanation of 5–500 characters. Submission creates a pending request for later Coordinator review; it does not remove the course or change its mandatory status. A second pending request for the same student and course is refused.

`GET /api/mandatory-course-removal-requests/students/:id/options` returns the Advising Student's current mandatory candidates, completed credit hours, failed-course count and eligible reason categories. `POST /api/mandatory-course-removal-requests/students/:id` accepts `{ courseId, reasonType, reason }`. The reason text is required for `other` and defaults to the category label for predefined reasons. Both routes require an active Advisor membership and an Advising Student target; Coordinators, Administrators, Normal Students and Advising Students are refused. Access does not depend on the assigned Advisor. Eligibility is rechecked on submission: first-makeup requests require the latest failed attempt to be a regular exam; second-makeup requests require a latest first-makeup failure and one or two failed mandatory candidates; deferral requires strictly more than 157 completed credit hours; and a restricted-pair request requires the course and another course from the same CS, Math or Physics code family in the student's open draft. The workbook comment does not name exact restricted course pairs, so family matching is the documented interpretation pending a definitive pair list.

Requests are stored in `mandatory_course_removal_requests` with student/course/requester snapshots, reason, status and eventual decision fields. The creation transaction also inserts the corresponding `AdvisingRequest` pending projection; a unique pending-per-course index prevents concurrent duplicate submissions. Request options mark a pending request so the Advisor cannot submit another. The Coordinator request list is added in requirement 65; search, filters, details and decisions follow in later requirements in this sequence.

Run `npm.cmd run test:mandatory-course-removal-requests --workspace=server` with `MONGODB_URI` configured in `server/.env`; the test uses an isolated temporary database and requires transaction-capable MongoDB. It creates the users, failed and passed records, courses, term and draft it needs. It covers authorization, makeup eligibility, the 157-hour boundary, restricted-pair eligibility, request snapshots and projection, duplicate prevention, and confirms that pending requests do not remove candidates. For a manual browser test, use an active Advisor account and an Advising Student with a failed regular-exam candidate; add a second failed course from the same makeup-eligibility case, and an open draft containing two courses in the same relevant code family to test all reason categories. A separate student with more than 157 passed credit hours is needed to exercise deferral. No seed account or data migration is added.

### Coordinator removal-request list (requirement 65)

A Coordinator opens **Operations → Removal requests** to see all mandatory-course removal requests, newest first. The list shows the student and ID, course code and name, Advisor, reason category, submission date and current status. It is read-only; filtering, opening details and decisions are added by requirements 67–69.

`GET /api/mandatory-course-removal-requests` is Coordinator-only and returns `{ requests, advisors }`. Each row includes only the request ID, student snapshot, course snapshot, Advisor name, reason category, status and submission time. It does not expose the free-text request reason, Advisor email or other private fields. The Advisor options contain only each snapshot's ID and name. Signed-out callers receive 401; all other roles receive 403.

Run `npm.cmd run test:mandatory-course-removal-request-list --workspace=server` with `MONGODB_URI` configured in `server/.env`; it uses an isolated temporary database and creates its own users, course and request records. It verifies Coordinator authorization, newest-first ordering, inclusion of pending and decided requests, and the minimal response fields. For a manual check, submit an Advisor request under requirement 64, then sign in as a Coordinator and open **Operations → Removal requests**. No additional seed data or migration is required.

### Coordinator removal-request search (requirement 66)

The Coordinator can search the list by a partial student ID, course code, Advisor name or Advisor GUC email. Search is case-insensitive, treats the input literally rather than as a regular expression, and can be cleared to restore the full list. The API accepts the optional `search` query parameter, limited to 254 characters. Matching is performed against the request's saved identity and course snapshots, so it remains stable if catalogue or account records change. The same isolated-database test script covers each search field, case-insensitive matching, literal metacharacters and excessive input length.

### Coordinator removal-request filters (requirement 67)

The Coordinator can filter by Advisor, request status (**Pending**, **Approved**, **Rejected** or **Withdrawn**) and an inclusive submitted-date range. Filters combine with search, and the **Clear filters** button restores the full list. The date range uses calendar days in UTC; a `from` date after `to`, invalid dates, unknown statuses and invalid Advisor IDs return 400. The request-list response includes the distinct Advisor IDs/names needed to populate the filter.

The same Coordinator-only endpoint accepts optional `advisorId`, `status`, `from` and `to` query parameters alongside `search`. All supplied conditions must match. Run `npm.cmd run test:mandatory-course-removal-request-list --workspace=server`; its isolated database verifies Advisor and status filters, inclusive date boundaries, combined filters and invalid input. For a manual check, have requests from two Advisors with different statuses and submission dates, then confirm each filter independently and in combination. No additional seed data or migration is required.

### Coordinator removal-request details (requirement 68)

The Coordinator selects **Open details** on a request in the current search/filter results. The detail view shows the saved student and course identities, requesting Advisor and GUC email, reason category and explanation, submission date and status. If the request has already been decided, it also shows the Coordinator response note, decider and decision date. **Back to results** preserves the current search and filters.

`GET /api/mandatory-course-removal-requests/:id` is Coordinator-only and returns a deliberately mapped `{ request }` detail object; it does not expose database user documents or requester IDs. Invalid or unknown request IDs return 404. The request-list integration test also checks the details authorization, response fields, approved-request decision snapshots and not-found behavior. For a manual check, open any row from **Operations → Removal requests**, verify its saved reason and student/course/Advisor details, then return and confirm the search/filter results are unchanged.

### Coordinator removal-request decisions (requirement 69)

From a pending request's details, the Coordinator must enter a 5–500 character response note and choose **Approve request** or **Reject request**. Approval records an approved `MandatoryCourseRemoval` linked to the source request, updates the request and its `AdvisingRequest` projection, and removes that course from every open/unprocessed draft for the student. If a draft had selected lecture/tutorial/lab groups, their assigned seats are released in the same MongoDB transaction. Changed drafts have validation and review approvals invalidated. Finalized drafts are left unchanged. The mandatory-candidates view then moves the course to **Removal approved (not mandatory)**. Rejection updates the request/projection and detail history but does not write an approval or alter drafts, so the candidate remains mandatory.

`POST /api/mandatory-course-removal-requests/:id/decision` accepts `{ decision: "approve" | "reject", responseNote }`. The operation is Coordinator-only, accepts only pending requests, and commits all changes atomically; duplicate/stale decisions return 409 and invalid notes or decisions return 400. If transactional MongoDB is unavailable, the route returns 503 without saving any part of the decision.

Run `npm.cmd run test:mandatory-course-removal-decision --workspace=server` with `MONGODB_URI` configured in `server/.env`; it uses an isolated transaction-capable test database. It covers authorization and validation, approval records and projections, moving candidates out of the mandatory list, removing the course from multiple open drafts, releasing assigned seats, invalidating draft review, preserving finalized drafts, rejection behavior and refusal of repeated decisions. For a manual test, use a pending Advisor request with a failed course; place it in an open draft with an assigned group and ensure the offering's assigned count reflects that seat. Approve once and confirm the open draft loses the course, the seat is released and the candidate becomes removal-approved. Repeat with another pending request and reject it; confirm the course remains mandatory and its draft and seat count are unchanged. No seed data or migration is added.

### Other eligible courses (requirement 70)

An Advisor opens **Advising students → View details → View other eligible courses**. A Coordinator opens **Administration → Student directory → View** on an Advising Student and chooses **View other eligible courses**. Select a term to see the other courses the student may take; **Refresh** reloads the term list and courses. The view is read-only and states when the student's major or current semester is insufficient to determine eligibility, when no matching published term offerings exist, or when no courses remain eligible in the selected term.

`GET /api/eligible-other-courses/students/:id/terms` lists terms that have at least one published offering matching the student's major and current semester and the course's offering season. `GET /api/eligible-other-courses/students/:id/terms/:termId` returns a minimal course list for that term. Both routes require an Advisor with active advising membership or a Coordinator, and an Advising Student target; access does not depend on student assignment. Administrators, Normal Students and Advising Students receive 403, signed-out callers receive 401, and invalid IDs or non-Advising Student targets receive 404. Courses are included only when their offering is published, lists the student's major and current semester as eligible, and its Term season is in the course's offering seasons. Passed courses (grade at or below 4.0) and courses with any prerequisite not passed are excluded; failed courses remain available for retakes. The offering's eligible-semester list is authoritative for semester progression. No course is excluded merely because it is a mandatory-course candidate. Results expose only course code, name, credit hours, recommended semester and prerequisite status; the endpoint has no write routes.

Run `npm.cmd run test:eligible-other-courses --workspace=server` with `MONGODB_URI` configured in `server/.env`; the test uses an isolated temporary database. It covers both staff roles and prohibited callers, term ordering and season matching, publication, major/semester eligibility, passed versus failed records, satisfied and unmet prerequisites, missing semester information and invalid targets. No additional seed data is required; the integration test creates its own users, courses, terms, offerings and records.

The course catalogue stores the total credit hours only. When creating a course offering, assign weekly lectures, tutorials and labs; their counts must total exactly half the course's credits because each weekly slot is 2 hours. For example, a 4-credit course needs exactly 2 weekly slots, in any lecture/tutorial/lab combination. Add every scheduled group with its type, group number, day, start/end times, room and maximum capacity. Assigned counts start at zero and remaining capacity is calculated by the system. Offerings are linked to a term (season and academic year), instructor GUC emails, eligible majors and semesters. Administrators can publish and unpublish offerings; only published offerings are available when creating schedules, planning graduation and requesting slot changes. An offering cannot be unpublished while an active or processed schedule depends on it. The API validates the offering fields and group details.

Deleting a catalogue course also removes its offerings and removes it from processed student schedules, schedule drafts and standard schedule templates. Other courses that listed it as a prerequisite have that prerequisite removed. Academic records and transcript snapshots are retained as historical records.

Deleting an individual course offering is also allowed when students are assigned to its groups. The offering is removed from matching student schedules, drafts, standard schedule templates and saved group preferences; academic records are retained.

To migrate existing data to this structure, run `npm.cmd run migrate:offering-slots --workspace=server`. The migration moves the existing catalogue slot allocation to each offering, assigns all-lecture slots if an offering has no prior allocation, validates each offering against its course credits, then removes slot fields from catalogue documents.

New offerings start unpublished and require Administrator publication. The legacy `migrate:publish-offerings` script publishes existing offerings; run it only after reviewing which records should become available. It does not replace ongoing manual publication controls.

### Wallet (requirement 89)

As an Advising Student, open **Account menu → My wallet**. The page shows the **Current balance** in Egyptian pounds with the time of the last transaction (Cairo time) and the number of transactions, then the **Transaction history**, newest first: date, type (**Refund · credit** or **Payment · debit**), the related request or payment with its reference, the amount with a `+` for credits and a `−` for debits, and the resulting balance. **Load more** fetches the next page and **Refresh** reloads everything. An empty wallet shows a zero balance and **No wallet transactions yet.** Other roles have no menu item. The wallet is view-only: there is no button, form or admin screen that adds or changes a transaction.

Both endpoints require the `advising_student` role (every other role receives 403, signed-out callers 401) and always act on the session user; no route accepts a student ID. `GET /api/wallet/me` returns `{ wallet: { balanceMinor, currency, transactionCount, lastTransactionAt } }`. `GET /api/wallet/me/transactions?before=<cursor>&limit=<n>` returns `{ transactions, nextCursor }`, newest first; `limit` defaults to 20 and is capped at 50, `before` is the `nextCursor` of the previous page, and either value that is not a positive whole number returns 400. Each transaction is `{ id, date, direction, kind, amountMinor, balanceAfterMinor, currency, related: { type, label, reference, requestType, requestTypeLabel } }`; the internal source model and source ID are never returned. There are no write routes: every other method or path under `/api/wallet` answers 404.

Transactions live in the new `wallet_transactions` collection (`server/src/models/WalletTransaction.js`), an append-only ledger. Amounts are whole piastres (`amountMinor`, 1 EGP = 100) in `EGP`, never fractions, and the page formats them with integer arithmetic in one helper. A `refund` is always a `credit` and a `payment` always a `debit`. Every entry stores the balance it produced (`balanceAfterMinor`) and its position in the student's wallet (`seq`, 1..N without gaps), so the current balance is simply the latest entry's resulting balance, or 0 for an empty wallet; there is no separate balance field that could drift. A debit larger than the current balance is refused, so a balance never goes negative. Entries are never updated or deleted, and the model rejects such operations; a correction is a new entry.

**Integration contract.** Wallet entries are written only by `postWalletTransaction({ studentId, direction, kind, amountMinor, related, occurredAt })` in `server/src/services/walletService.js`. No route calls it; the seed uses it, and every future payment or refund module MUST post through it rather than writing to the collection. `related` names the caller's own document in `sourceModel` / `sourceId`, with `type` (`request` or `payment`), a display `label` of up to 120 characters, and optionally `requestType` (one of the `AdvisingRequest` types) and a short `reference`. The function works on a standalone MongoDB without multi-document transactions: each post is one insert placed directly after the entry its balance was computed from, a unique `{ student, seq }` index rejects a concurrent post that took the same position, and the post is then recomputed and retried (up to `MAX_POST_ATTEMPTS`, 10). A unique index on source model, source ID and kind makes posting idempotent: posting the same refund or payment again returns the existing entry with `created: false` and changes nothing, so a module can safely retry. It throws a `WalletError` with a `code` (`INVALID_INPUT`, `UNKNOWN_STUDENT`, `INSUFFICIENT_BALANCE`, `SOURCE_CONFLICT` or `BUSY`), which the calling module should handle before confirming its own payment or refund.

Seed demo data with `npm.cmd run seed:wallet --workspace=server` after the account seed. It posts three refunds and two payments for `advising.student@student.guc.edu.eg` through the wallet service, ending on a balance of EGP 1,700.00; the source IDs are fixed, so running it again adds nothing, and it refuses to run in production. Run `npm.cmd run test:wallet --workspace=server`; the input-validation tests need no database, and the rest need the MongoDB deployment configured by `MONGODB_URI` in `server/.env` and use a uniquely named temporary database. They cover access for every role, own-wallet-only access, the empty wallet, the balance chain, refund and payment pairing, invalid amounts, refused overdrafts, idempotent posting, ten parallel posts, pagination and invalid cursors, the absence of write routes, the append-only rules and private-field exclusion.

### Password reset

The login page's **Forgot password?** flow requests a six-digit code through `POST /api/auth/password-reset/request`, then confirms the code and new password through `POST /api/auth/password-reset/confirm`. Codes expire after 10 minutes, allow at most five verification attempts, and are stored as keyed digests. A successful reset stores a bcrypt hash as the user's new password hash. Reset requests are limited to three per email address and 20 per client IP in 15 minutes; requests for different accounts no longer share the strict per-account limit. Confirmations are also rate limited.

Password-reset codes are sent to the GUC email entered by the user and matched to the active account. Use a real inbox only in your private `server/.env`; never commit SMTP credentials. The profile's **Change password** action reuses this same OTP flow.
