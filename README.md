# ClassRoyale: University Schedule Management System

ClassRoyale is a MERN web application for the German University in Cairo (GUC). It brings schedules, academic advising, course administration, extra-hours payments and the paperwork around them into one role-based portal. Six roles use it, each seeing only what applies to them: Normal Students, Advising Students, Advisors, Coordinators, Administrators and Teaching Assistants.

The project was built for the Advanced Computer Lab course (CSEN 704 / DMET 706, Winter 2026) by team **Batates**. This README follows the course's README template; requirement numbers (for example *req 62*) refer to the course's system-requirements sheet.

**Contents:** [Motivation](#motivation) · [Build Status](#build-status) · [Code Style](#code-style) · [Screenshots](#screenshots) · [Tech/Framework used](#techframework-used) · [Features](#features) · [Code Examples](#code-examples) · [Installation](#installation) · [API Reference](#api-reference) · [Tests](#tests) · [How to Use?](#how-to-use) · [Contribute](#contribute) · [Credits](#credits) · [License](#license) · [Detailed implementation reference](#detailed-implementation-reference)

## Motivation

Advising at the GUC is a chain of manual steps. Advisors work out which failed or unattended courses a student must retake, build a schedule group by group, and get approvals for exceptions such as extra credit hours, removed mandatory courses or exit exams. Coordinators chase every pending decision, and the paperwork goes back and forth by email. Normal students, whose schedules are fixed by group, have no simple way to swap groups.

ClassRoyale puts that whole process in one place:
- each step is checked against the university's rules (credit-hour allowances, prerequisites, timetable clashes, seat capacity);
- every student's workflow status and blocking step are visible;
- each request has a decision trail.

The goal is for students to get a valid schedule sooner, and for staff to spend less time on coordination.

## Build Status

The application runs end to end on the `main` branch. The React client builds, and the automated test suite is described in [Tests](#tests). It is not a perfect project. These are the known issues and limitations at the time of writing:

| Area | Issue |
| --- | --- |
| Test suite | The latest full run (27 Nov 2026) had **15 of 413 tests failing**, in four files. `schedulingPreferences.test.js` has 13 failures, where the tests and the current student preference routes disagree (not yet investigated). `transcriptAccess.test.js` has 1: its hand-built request and response objects predate the route's newer semester-PDF option, so the route itself works in the app. `removalDirectory.test.js` has 1, in a leap-day date-filter case. `timetableDistribution.test.js` has 1, in the template clash check. |
| Card payments (req 91) | Stripe runs in **test mode only**, and needs `STRIPE_SECRET_KEY=sk_test_…` in `server/.env`; without it, paying by card is refused with a clear message. A payment is confirmed when Stripe returns the student to the site. There is no webhook yet, so if the student closes the browser on Stripe's page after paying, the request stays *Awaiting Payment Choice* and the payment has to be reconciled manually. |
| Extra-hours limit (req 83) | Outside semesters 9–10, a student may add at most 3 extra hours, counting each requested course's **full** credit hours. Almost every course is 4–8 hours, and the short ones are first-year courses most students have passed, so semester 5–8 students can rarely request extra hours. The team still has to decide whether to count only the hours above the allowance instead. |
| Seed data | The test-data seed has no account in *Awaiting Payment Choice* or *Ready to Process*: under the 3-hour rule above, no seeded semester 5–8 student has a valid request. Those statuses appear only after testing in the app. |
| Shared development database | The team develops against one shared MongoDB Atlas cluster. Database tests create temporary `bt_<id>` databases and drop them, but a crashed run can leave them behind; Atlas then hits its 500-collection limit and every test that needs a new collection fails until they are dropped. |
| Email features | Password reset, Advisor-membership emails and probation warnings need SMTP settings. Without them those actions fail; the rest of the site works. |
| Google Calendar sync (req 116) | Needs Google OAuth credentials and `CALENDAR_ENCRYPTION_KEY`; it cannot be used without them. |
| Development proxy | The Vite dev server proxies `/api` to port 5000. Changing the API `PORT` also requires changing [`client/vite.config.js`](client/vite.config.js). |
| Client bundle | The production build is one JavaScript chunk larger than 500 kB, so Vite prints a size warning. Pages are not code-split yet. |
| Legacy data | A few drafts created before drafts were limited to the scheduling term (for example two Spring 2027 drafts) still exist and cannot be processed. Older per-requirement seed scripts still use the previous demo emails; use `seed:test-data` instead. |
| Code style | Indentation is not uniform (most files use two spaces, some offering code four), and there is no linter configured to enforce the conventions below. |

## Code Style

The code uses JavaScript ES modules (`import` / `export`) on both sides and React function components with hooks. No StandardJS/XO preset is enforced; these are the conventions the team follows:

| Convention | Examples |
| --- | --- |
| `camelCase` for variables, functions and fields | `validateTermInput`, `studentProfile`, `assignedAdvisor` |
| `PascalCase` for React components and Mongoose models | `StudentSchedulePage.jsx`, `DraftBuilder.jsx`, `ExtraHoursRequest.js` |
| `UPPER_SNAKE_CASE` for shared constants | `MAX_TOTAL_HOURS`, `SLOT_TYPES`, `PROBATION_GPA_MIN` |
| Descriptive module names by role | `extraHoursRoutes.js`, `walletService.js`, `termValidation.js` |
| Lowercase hyphenated CSS classes | `draft-builder`, `extra-hours-breakdown`, `page-heading` |
| Tests named after the feature | `server/test/<feature>.test.js`, using `node:test` and `node:assert/strict` |

Formatting: two-space indentation, single quotes and semicolons in most files. Keep the surrounding style when editing.

Layering on the server:
- HTTP handlers live in `routes/`;
- business rules in `services/`;
- schemas in `models/`;
- input checks in `validation/`.

Comments name the requirement a rule comes from (for example `// Requirement 83: …`). Identity always comes from the session, never from the request body. Every input is validated on the server, and conflicting edits are refused with `409` using revision checks.

## Screenshots

Ten screenshots of the running application with the seeded test data (captured on 27 November 2026). The images are stored in [`docs/screenshots/`](docs/screenshots/).

### 1. Sign in

Students and staff sign in with their GUC email; password recovery starts here.

![ClassRoyale sign-in page](docs/screenshots/01-sign-in.jpg)

### 2. Normal student's weekly schedule

The processed weekly timetable with lectures, tutorials and labs per slot, plus registered courses and total credit hours (req 31–33).

![Weekly timetable of a normal student](docs/screenshots/02-weekly-schedule.jpg)

### 3. Academic history

Completed, current and remaining courses with grades, GPA and completed hours (req 54).

![Academic history with completed courses and grades](docs/screenshots/03-academic-history.jpg)

### 4. Advising student details (Advisor view)

Student information, advising reason, credit-hour allowance, schedule status, blocking step and bachelor-project eligibility (req 53, 59).

![Advisor's view of an advising student's details](docs/screenshots/04-advising-student-details.jpg)

### 5. Draft schedule builder

The guided builder: mandatory courses, other courses, slot assignment and review. A credit-hour summary is at the top, with the student's preferences and the bachelor project at the side (req 58, 60–82).

![Draft schedule builder with credit-hour summary and steps](docs/screenshots/05-draft-schedule-builder.jpg)

### 6. Coordinator's pending-work dashboard

Every student's derived workflow status, blocking step and request awaiting action, grouped by Advisor (req 122).

![Pending-work dashboard](docs/screenshots/06-pending-work-dashboard.jpg)

### 7. Slot-change requests

Coordinator queue of slot-change requests, with status tabs, search and filters (req 43–48).

![Slot-change request list](docs/screenshots/07-slot-change-requests.jpg)

### 8. Extra-hours approvals

Extra-hours requests with search by student ID and filters for Advisor, decision, settlement option and settlement status (req 84–87).

![Extra-hours approvals with filters open](docs/screenshots/08-extra-hours-approvals.jpg)

### 9. Extra-hours payment (student)

An approved request itemised by course: credit hours, price per hour, subtotals and total, plus the payment receipt (req 88, 94).

![Student's extra-hours cost breakdown and receipt](docs/screenshots/09-extra-hours-payment.jpg)

### 10. Course offerings (Administrator)

Offerings for a term with publication controls, weekly session counts and duplication from a previous term (req 22–27).

![Course offerings list](docs/screenshots/10-course-offerings.jpg)

## Tech/Framework used

The stack is **MongoDB, Express, React and Node.js (MERN)**. Versions below are the ones installed from `package-lock.json`.

| Technology | Version | Used for |
| --- | --- | --- |
| Node.js / npm | 20.19+ or 22.12+ (developed on 24.11) | Runtime and npm workspaces (`client`, `server`) |
| React / React DOM | 19.3.0 | Student and staff interfaces |
| Vite + `@vitejs/plugin-react` | 7.3.6 / 5.2.0 | Dev server, `/api` proxy and production build |
| Express | 5.2.1 | REST API and middleware |
| MongoDB + Mongoose | Atlas (replica set) / Mongoose 8.24.4 | Data, schemas, indexes and multi-document transactions |
| `express-session` + `connect-mongo` | 1.19.0 / 6.0.0 | HTTP-only session cookies stored in MongoDB |
| `bcryptjs`, `express-rate-limit` | 3.0.3 / 8.7.0 | Password hashing and OTP rate limits |
| Stripe (`stripe` Node library) | 23.1.0 | Card payments through Stripe Checkout in test mode (req 91) |
| Nodemailer | 10.0.13 | Password-reset, Advisor-membership and probation emails |
| Google Calendar API (OAuth 2.0) | REST | Syncing a processed schedule to Google Calendar (req 116) |
| ExcelJS / PDFKit | 4.4.0 / 0.20.2 | Course import from CSV/XLSX and transcript PDFs |
| `@hello-pangea/dnd` | 18.0.1 | Drag-and-drop ranking of scheduling preferences |
| Lucide React | 1.50.0 | Icons |
| `cors`, `dotenv`, `concurrently` | 2.8.6 / 16.6.1 / 9.2.4 | Origin settings, environment loading, running client and server together |
| `node:test` + `mongodb-memory-server` | Built in / 10.1.4 | Automated tests |

```text
Batates/
├── package.json              # Workspace scripts (dev, build, start)
├── client/src/               # React app
│   ├── App.jsx               # Sign-in, navigation and page selection
│   ├── admin/                # Coordinator and Administrator pages
│   ├── advising/             # Advisor pages, draft builder, extra hours
│   ├── academic/             # Academic history, transcripts, mandatory courses
│   ├── preferences/          # Scheduling preferences
│   └── components/           # Shared UI (dropdowns, dialogs, badges, filters)
├── server/src/
│   ├── models/               # Mongoose schemas
│   ├── routes/               # Express endpoints
│   ├── services/             # Business rules (drafts, extra hours, wallet, payments…)
│   ├── validation/           # Input validation
│   └── scripts/              # Seeds and data migrations
├── server/test/              # Automated tests
└── docs/                     # Screenshots, Postman collection, test accounts
```

## Features

Every feature below is enforced on the server and reflected in the database, not just in the interface.

| Area | Features (requirement numbers) |
| --- | --- |
| Accounts | Sign in with GUC email and password, password reset by emailed one-time code, log out, role-specific profile, in-app notifications with read/unread (1–5) |
| Student directory | Coordinators and Administrators list every student with workflow status, search by ID/name/email, filter by type, Advisor, major, semester, standing and status, open details (6–9); Administrators activate or deactivate accounts (10) |
| Advisors | Coordinators add or remove Advisors by GUC email (with email notice) and assign or reassign each advising student's Advisor; students see their Advisor (11–15) |
| Terms and catalogue | Create and update terms with advising and swap deadlines (overlapping or mis-dated terms are refused) (16–17); create, view, update and delete courses (18–21); import courses from CSV (128) |
| Course offerings | Create, view, update and delete offerings and their lecture, tutorial and lab groups; duplicate a previous term's offerings; publish or unpublish (22–27) |
| Standard schedules | Coordinators create and update standard schedule templates by major, semester and group, and assign normal students to groups (28–30) |
| Schedules | Weekly timetable for students and staff, registered courses with credit hours, course slot details, download or print (31–33, 49) |
| Group swaps | Normal students see eligible destination groups, submit, view, complete and withdraw whole-schedule swap requests before the deadline (34–39) |
| Slot changes | Advising students request one slot change and can withdraw it; Advisors and Coordinators list, search and filter requests, compare alternatives with seats and clashes, and approve or reject (40–48) |
| Advising workspace | Advisors list, search and filter advising students and open their details; view academic history, transcripts by year with PDF download, preferences, advising reasons, credit-hour allowance and bachelor-project eligibility (50–59) |
| Scheduling preferences | Advising students rank day, time and group preferences with a note before the deadline; staff see them while building the draft (57–58) |
| Draft schedule builder | One guided builder: open a draft for the scheduling term; select mandatory courses within the allowance; add or remove eligible courses (one click for the semester plan); assign, change or remove lecture, tutorial and lab groups with live seat counts; see credit-hour totals and every validation issue; save and continue later; mark ready for student review; process; reopen with a reason (60–63, 70–82) |
| Bachelor project | Add the project to an eligible student's draft for Winter or Spring, with the companion-course limits (2 core, 2 humanities) (60) |
| Mandatory-course removal | Advisors request a removal with a reason; Coordinators list, search, filter, open and decide (64–69) |
| Extra credit hours | Advisors request extra hours for specific courses, with the reason shown when a student cannot have any; Coordinators view, search by student ID, filter and approve or reject; Advisors withdraw before a decision (83–87, 96) |
| Payments | Students see the itemised approved request; pay now from their wallet or by card through the Stripe sandbox, or defer to the next installment; retry a cancelled card payment; download a receipt or deferral confirmation; see payment and decision history (88–95, 97) |
| Wallet | Balance and transaction history in EGP; append-only ledger with no overdrafts (89) |
| Financial records | Coordinators and Administrators list, search, filter, open and export extra-hours financial records, and refund paid or cancel deferred charges (98–102, 127) |
| Graduation plans and exit exams | Advisors create, update, delete, save and submit graduation plans and request exit exams; Coordinators view, search, filter and decide; students see their accepted plan and exit-exam status (103–115) |
| Notifications and reminders | Notifications for swaps, schedule review, slot changes, processing, extra-hours decisions and payments; Advisor and Coordinator notifications; reminders before the advising deadline; probation warning email after two consecutive probation semesters (117–121) |
| Oversight | Coordinator pending-work dashboard (122); schedule activity history with filters, search and export (123–126) |
| Calendar | Connect a Google account and sync a processed schedule to Google Calendar (116) |

## Code Examples

Six functions from the server, each tied to a requirement.

### 1. GPA: only the latest attempt of each course counts

Source: [`academicHistoryService.js`](server/src/services/academicHistoryService.js). A makeup replaces the regular exam and a retake replaces earlier attempts. Transfer credits are excluded.

```js
export function latestResultPerCourse(records) {
  const latest = new Map();
  for (const record of records.filter(graded)) {
    const key = courseKey(record);
    const current = latest.get(key);
    if (!current || (termOrderOf(record) ?? -1) > (termOrderOf(current) ?? -1)) latest.set(key, record);
  }
  return [...latest.values()];
}

export function gpaOf(records) {
  const results = latestResultPerCourse(records);
  const hours = results.reduce((sum, record) => sum + record.creditHours, 0);
  return hours > 0
    ? Number((results.reduce((sum, record) => sum + record.grade * record.creditHours, 0) / hours).toFixed(GPA_DECIMALS))
    : null;
}
```

### 2. Credit-hour allowance (req 59)

Source: [`advisingStudentOverview.js`](server/src/services/advisingStudentOverview.js). The allowance depends on the semester. A student on probation (GPA ≥ 3.70 on the GUC scale) gets 75% of it and cannot receive extra hours.

```js
export function calculateCreditHourAllowance(currentSemester, gpa) {
  const standardHours = standardHoursForSemester(semesterNumber(currentSemester));
  const isProbation = typeof gpa === 'number' ? gpa >= PROBATION_GPA_MIN : null;
  return {
    standardHours,
    allowedHours: standardHours === null || isProbation === null
      ? null
      : isProbation ? Math.ceil(standardHours * 0.75) : standardHours,
    gpa: typeof gpa === 'number' ? gpa : null,
    isProbation,
    canReceiveIncrease: isProbation === null ? null : !isProbation,
  };
}
```

### 3. Draft credit-hour summary (req 73)

Source: [`draftCreditHours.js`](server/src/services/draftCreditHours.js). Approved extra hours raise the allowance by each approved course's hours.

```js
export function draftCreditHours(courses, allowedHours, approvals) {
  let selected = 0;
  let extra = 0;
  for (const { course, creditHours } of courses) {
    selected += creditHours;
    extra += Math.min(creditHours, approvals[course] ?? 0);
  }
  return { selected, allowed: allowedHours, extra,
    remaining: allowedHours == null ? null : Math.max(0, allowedHours + extra - selected),
    exceedsAllowance: allowedHours != null && selected > allowedHours + extra };
}
```

### 4. Deriving a student's workflow status (req 6, 122)

Source: [`workflowStatus.js`](server/src/utils/workflowStatus.js), abridged. The status is computed from the data rather than stored, so it can never fall out of date.

```js
export function deriveWorkflowStatus(student, activeDraft = null, pending = [], settlements = []) {
  const profile = student.studentProfile ?? {};
  // (normal students are handled separately)
  const processedAt = profile.processedSchedule?.processedAt;
  if (processedAt && (!activeDraft || new Date(processedAt) >= new Date(activeDraft.updatedAt))) return 'Processed';
  if (pending.some((item) => item.type === 'slot_change')) return 'Change Request Pending';
  if (pending.length || settlements.some((item) => item.status === 'Pending')) return 'Pending Approval';
  if (settlements.some((item) => ['Approved', 'Awaiting Payment Choice'].includes(item.status))) return 'Awaiting Payment Choice';
  if (settlements.some((item) => item.status === 'Deferred')) return 'Deferred to Next Installment';
  if (activeDraft && !activeDraft.finalizedAt) {
    if (settlements.some((item) => item.status === 'Paid') && activeDraft.readyForStudentReviewAt) return 'Ready to Process';
    if (activeDraft.readyForStudentReviewAt && activeDraft.readyForStudentReviewBy) return 'Ready for Student Review';
    return 'Draft';
  }
  return processedAt ? 'Processed' : 'Not Started';
}
```

### 5. A term must start in its season (req 16–17)

Source: [`termValidation.js`](server/src/validation/termValidation.js). For example, a "Winter 2026" term must start between 1 Aug 2026 and 31 Jan 2027.

```js
const SEASON_START_WINDOWS = {
  Winter: [[8, 0], [1, 1]],
  Spring: [[2, 0], [6, 0]],
  Summer: [[6, 0], [9, 0]],
};

export function seasonStartWindow(season, year) {
  const [[fromMonth, fromOffset], [toMonth, toOffset]] = SEASON_START_WINDOWS[season];
  return {
    from: new Date(Date.UTC(year + fromOffset, fromMonth - 1, 1)),
    to: new Date(Date.UTC(year + toOffset, toMonth, 0)), // day 0 = last day of toMonth
  };
}
```

### 6. Opening a Stripe test-mode checkout (req 91)

Source: [`paymentGateway.js`](server/src/services/paymentGateway.js). Card details are entered on Stripe's own page, so they never reach the server. The checkout is itemised exactly like the approved request.

```js
export function createCheckoutSession({ request, email, successUrl, cancelUrl }) {
  return gateway().checkout.sessions.create({
    mode: 'payment',
    client_reference_id: String(request._id),
    metadata: { requestId: String(request._id), studentId: String(request.student) },
    ...(email ? { customer_email: email } : {}),
    line_items: request.courses.map((course) => ({
      quantity: 1,
      price_data: {
        currency: 'egp',
        unit_amount: course.costMinor,
        product_data: { name: `${course.courseCode} – ${course.courseName}` },
      },
    })),
    success_url: successUrl,
    cancel_url: cancelUrl,
  });
}
```

## Installation

### Prerequisites

- **Node.js** 20.19+ or 22.12+, with npm. This is Vite's requirement; the team develops on Node 24.
- **MongoDB** as a replica set. MongoDB Atlas (the free tier works) is easiest. Schedule processing, seat assignment and payments use multi-document transactions, which a standalone local `mongod` does not support.
- **Git**.
- *Optional:*
  - SMTP credentials, for email features;
  - a Stripe account in **test mode**, for card payments;
  - Google OAuth credentials, for calendar sync.

### Set up and run

1. Clone the repository and install both workspaces from the root:

   ```sh
   git clone https://github.com/Advanced-Computer-Lab-2026/Batates.git
   cd Batates
   npm ci
   ```

2. Create `server/.env`. It is ignored by Git, so never commit it. Generate secrets with:

   ```sh
   node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
   ```

   ```dotenv
   MONGODB_URI=mongodb+srv://<user>:<password>@<cluster>/<database>
   SESSION_SECRET=<generated secret>
   PORT=5000
   CLIENT_ORIGIN=http://localhost:5173
   NODE_ENV=development

   # Email (password reset, Advisor membership, probation warnings)
   SMTP_HOST=smtp.example.com
   SMTP_PORT=587
   SMTP_SECURE=false
   SMTP_USER=<user>
   SMTP_PASS=<password>
   MAIL_FROM=<sender address>

   # Card payments: Stripe TEST secret key (live keys are refused)
   STRIPE_SECRET_KEY=sk_test_...

   # Google Calendar sync (optional)
   GOOGLE_CALENDAR_CLIENT_ID=<client id>
   GOOGLE_CALENDAR_CLIENT_SECRET=<client secret>
   GOOGLE_CALENDAR_REDIRECT_URI=http://localhost:5000/api/calendar/google/callback
   CALENDAR_ENCRYPTION_KEY=<64 hex characters>

   # Optional
   # OTP_SECRET=<separate secret for one-time codes>
   # DNS_SERVERS=1.1.1.1,8.8.8.8   # if Atlas SRV lookups fail
   # UNIVERSITY_TIMEZONE=Africa/Cairo
   ```

3. Load the test data into a **development** database. Run it first without `--apply` to see what would change. With `--apply` it backs up every collection to `server/seed-backups/` first.

   ```sh
   npm run seed:test-data --workspace=server -- --apply
   ```

   Every seeded account uses the password `DevTestPass123!` (or `SEED_PASSWORD` if set). The accounts and what each one demonstrates are listed in [`docs/TEST_ACCOUNTS.md`](docs/TEST_ACCOUNTS.md).

4. Start the client and the API together:

   ```sh
   npm run dev
   ```

   Open <http://localhost:5173>. The API health check is <http://localhost:5000/api/health>. On Windows PowerShell, use `npm.cmd` if script execution is blocked.

| Command (from the repository root) | Purpose |
| --- | --- |
| `npm run dev` | Run the React client and the API together |
| `npm run dev:client` / `npm run dev:server` | Run one of them |
| `npm run build` | Build the client into `client/dist` |
| `npm start` | Run the API only |
| `node --test --test-concurrency=1 server/test/*.test.js` | Run the whole test suite |

**Card payments for testing:** with a test key set, use card `4242 4242 4242 4242`, any future expiry date and any CVC. The card `4000 0000 0000 0002` is declined.

## API Reference

Base URL in development: `http://localhost:5000`. Requests and responses are JSON, except transcript PDFs and CSV exports.
- **Authentication:** sign in first and send the `classroyale.sid` session cookie (`credentials: 'include'` in the browser).
- **IDs:** in staff routes these are MongoDB document IDs, not the formatted academic student ID.
- **Errors:** `401` when not signed in, `403` for the wrong role, `400` for invalid input, `404` when not found, `409` for conflicts (stale revisions, seats taken, rule violations), and `429` for rate limits.

| Method and route | Who | What it does |
| --- | --- | --- |
| `GET /api/health` | Public | API and database health |
| `POST /api/auth/login` | Public | `{ email, password }` → `{ user }` and a session cookie |
| `POST /api/auth/logout` | Signed in | Ends the session |
| `POST /api/auth/password-reset/request` | Public (rate limited) | `{ email }` → emails a one-time code |
| `POST /api/auth/password-reset/confirm` | Public (rate limited) | `{ email, code, newPassword }` |
| `GET /api/profile/me` | Signed in | Own profile |
| `GET /api/notifications` | Signed in | Own notifications and unread count |
| `GET /api/students` | Coordinator, Administrator | Student directory with search and filters |
| `PATCH /api/students/:id/advisor` | Coordinator | Assign or reassign an advising student's Advisor |
| `POST /api/advisors` | Coordinator | `{ email }` → adds an Advisor |
| `POST /api/terms` | Administrator | Creates a term (dates and season validated, overlaps refused) |
| `GET /api/course-offerings?termId=<id>` | Administrator, Coordinator | Offerings and groups for a term |
| `POST /api/course-offerings/duplicate` | Administrator | Copies a previous term's offerings as unpublished drafts |
| `GET /api/student-schedule/me/current` | Student | Own current schedule |
| `POST /api/student-schedule/students/:id/draft` | Advisor, Coordinator | `{ termId }` → opens a draft (scheduling term only) |
| `PUT /api/student-schedule/students/:id/mandatory-courses` | Advisor, Coordinator | `{ revision, courseIds }` → mandatory selection |
| `POST /api/eligible-other-courses/students/:id/terms/:termId/courses` | Advisor, Coordinator | `{ revision, courseCode }` → adds an eligible course |
| `PUT /api/student-schedule/students/:id/courses/:courseId/slots/:slotType` | Advisor, Coordinator | `{ revision, groupNumber }` → assigns a lecture, tutorial or lab group |
| `POST /api/student-schedule/students/:id/review-ready` | Advisor, Coordinator | Marks a valid draft ready for student review |
| `POST /api/student-schedule/students/:id/process` | Advisor, Coordinator | Processes a valid schedule |
| `POST /api/student-schedule/students/:id/reopen` | Advisor, Coordinator | `{ revision, reason }` → reopens a processed schedule |
| `POST /api/swap-requests` | Normal student | Submits a whole-schedule swap request |
| `POST /api/slot-change-requests` | Advising student | Requests a slot change |
| `POST /api/slot-change-requests/:id/decision` | Advisor, Coordinator | Approves or rejects a slot change |
| `GET /api/academic-history/me/transcripts/:academicYear/pdf` | Advising student | Transcript PDF |
| `PUT /api/scheduling-preferences/me/terms/:termId` | Advising student | Saves ranked preferences before the deadline |
| `GET /api/extra-hours/staff/options/:student` | Advisor | Courses that can be requested, or the rule that blocks a request |
| `POST /api/extra-hours` | Advisor | `{ studentId, termId, courses }` → extra-hours request |
| `GET /api/extra-hours?search=&decision=&settlementOption=&settlementStatus=&advisorId=` | Coordinator | Search and filter requests |
| `PATCH /api/extra-hours/:id/decision` | Coordinator | `{ decision, note }` → approve or reject |
| `PATCH /api/extra-hours/:id/settle` | Advising student | `{ settlementOption: "Wallet" \| "Installment" }` pays or defers; `"Gateway"` returns a Stripe `checkoutUrl` |
| `POST /api/extra-hours/:id/gateway/confirm` | Advising student | `{ sessionId }` → verifies the payment with Stripe and marks the request Paid |
| `GET /api/wallet/me/transactions` | Advising student | Wallet history (paginated) |
| `GET /api/extra-hours-financial-records/export` | Coordinator, Administrator | CSV export of filtered financial records |
| `POST /api/graduation-plans/:id/decision` | Coordinator | Accepts or rejects a graduation plan |
| `POST /api/exit-exam-requests/students/:id` | Advisor | Requests an exit exam |
| `GET /api/workflow-dashboard` | Coordinator | Pending-work dashboard |
| `GET /api/activity-history-search/export` | Coordinator, Administrator | Exports schedule activity history |

Example: paying an approved request by card from the browser:

```js
const response = await fetch(`/api/extra-hours/${requestId}/settle`, {
  method: 'PATCH',
  credentials: 'include',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ settlementOption: 'Gateway' }),
});
const { checkoutUrl } = await response.json();
window.location.assign(checkoutUrl); // Stripe returns to /?gateway=success&session_id=…
```

## Tests

### Automated tests (Node.js test runner)

The project uses Node's built-in test runner (`node:test` with `node:assert/strict`), not Jest. Two kinds of test:
- **Unit tests** check pure rules, such as GPA, allowances, term windows and workflow status.
- **Integration tests** start the Express routes against a real MongoDB database. Each one creates a temporary database named `bt_<random id>` on the cluster in `MONGODB_URI` and removes it at the end, so the application's own data is never touched.

```sh
# Whole suite, one file at a time
node --test --test-concurrency=1 server/test/*.test.js

# A single feature
node --test server/test/extraHoursLimits.test.js
```

**Latest full run (27 November 2026):** 57 test files, 413 tests. **398 passed and 15 failed**; the failures are listed under [Build Status](#build-status). The run took about 7 minutes against the shared Atlas cluster.

Some of the test files:

| Test file | What it checks |
| --- | --- |
| [`extraHoursLimits.test.js`](server/test/extraHoursLimits.test.js) | Req 83: the 3-hour and 34-hour limits, semester 9–10 limits, per-hour pricing, invalid requests, and the reason shown for each blocked case |
| [`extraHoursGateway.test.js`](server/test/extraHoursGateway.test.js) | Req 91: Stripe test-key checks, itemised checkout, unpaid, mismatched or foreign sessions apply nothing, one successful payment, wallet balance, installment deferral |
| [`extraHoursReversal.test.js`](server/test/extraHoursReversal.test.js) | Req 102: refunds and cancellations of extra-hours charges |
| [`draftCreation.test.js`](server/test/draftCreation.test.js) | Req 62: only the scheduling term, no second draft for a processed term, one open draft per student even under concurrent requests |
| [`mandatoryCourseSelection.test.js`](server/test/mandatoryCourseSelection.test.js) | Req 63: mandatory courses within the allowance; missing courses offered this term block the draft, others are carried over |
| [`bachelorProject.test.js`](server/test/bachelorProject.test.js) | Req 60: eligibility, season choice and companion-course limits, settled through extra hours |
| [`termValidation.test.js`](server/test/termValidation.test.js) | Req 16–17: a term's start date must fall in its season and year |
| [`academicHistory.test.js`](server/test/academicHistory.test.js) | Req 54: role checks, GPA from latest attempts, private fields hidden |
| [`wallet.test.js`](server/test/wallet.test.js) | Req 89: no overdrafts, append-only ledger, idempotent and concurrent posts |
| [`financialRecords.test.js`](server/test/financialRecords.test.js) | Req 98–101, 127: listing, search, filters, details and export |
| [`workflowStatus.test.js`](server/test/workflowStatus.test.js) | Req 6, 122: status and blocking step derived for every situation |

An excerpt from `extraHoursLimits.test.js`:

```js
await t.test('outside the final year: at most 3 extra hours, counting full course hours', async () => {
  const user = await student(5, { hours: 29 }); // allowance 30, 1 hour left in it
  const options = await getExtraHoursOptions(user._id);
  assert.equal(options.availableHours, 3);
  assert.deepEqual(fits(options), ['EXT 102']);
  await assert.rejects(ask(user, [four]), /add 4 hours, but only 3 are available/);
  const request = await ask(user, [two]);
  assert.equal(request.totalCostMinor, 2 * 80000); // EGP 800 per hour for a new course
});
```

### Postman tests

[`docs/postman/ClassRoyale.postman_collection.json`](docs/postman/ClassRoyale.postman_collection.json) contains nine requests with `pm.test` assertions: health, sign-in, own profile, academic history, wallet, a transaction page, an invalid page size (`400`), logout, and a protected request after logout (`401`). To run it:
1. Import it into Postman and set `baseUrl` to `http://localhost:5000`.
2. Set `password` to the seed password. The email defaults to the model advising student.
3. Run the collection in order with cookies enabled.

The same collection runs from the command line with Newman:

```sh
npx newman run docs/postman/ClassRoyale.postman_collection.json --env-var "password=DevTestPass123!"
```

The last recorded run (11 October 2026, Newman) passed 9 requests and 18 assertions with no failures; see [`docs/TEST_RESULTS.md`](docs/TEST_RESULTS.md). Since then, the seed renamed the demo account, and the collection's default email was updated to `mohamed.saleh@student.guc.edu.eg`. Re-run it before submission.

## How to Use?

1. Follow [Installation](#installation), run `npm run dev` and open <http://localhost:5173>.
2. Sign in with one of the model accounts below (password `DevTestPass123!`). [`docs/TEST_ACCOUNTS.md`](docs/TEST_ACCOUNTS.md) lists every account and what it demonstrates.

   | Role | Account |
   | --- | --- |
   | Normal student | `ahmed.mostafa@student.guc.edu.eg` |
   | Advising student | `mohamed.saleh@student.guc.edu.eg` |
   | Advisor | `karim.adel@guc.edu.eg` |
   | Coordinator | `nadia.sherif@guc.edu.eg` |
   | Administrator | `mona.fawzy@guc.edu.eg` |

3. **Normal student:**
   - **My schedule** shows the weekly timetable, with download or print.
   - **Swap requests** lets you pick eligible destination groups and submit, complete or withdraw a swap.
4. **Advising student:**
   - **Scheduling preferences:** rank preferences before the deadline.
   - **My schedule:** see the draft once it's ready for review, or the processed schedule.
   - **Slot-change requests:** request or withdraw a change.
   - **Academic history:** grades, transcripts and PDF download.
   - **Graduation plan** and **Exit-exam requests:** view decisions.
   - **Extra-hours payments:** pay an approved request from the wallet or by card, or defer it.
   - **My wallet:** balance and history.
5. **Advisor:**
   - **Student directory:** search or filter, then open a student.
   - **Create open draft schedule:** starts a draft for the current scheduling term.
   - **Schedule tools → Weekly schedule:** opens the draft builder. Confirm mandatory courses, add courses (or the semester plan in one click), assign groups, check issues, then mark ready for review or process.
   - **Request extra hours:** request extra hours; the reason is shown if the student can't have any.
   - **Graduation plans:** create and submit plans; mandatory-course removals and exit exams are requested from the student's page.
6. **Coordinator:**
   - **Pending work:** what is blocked and why.
   - **Requests:** decide slot changes, removals, exit exams, graduation plans and extra hours (search and filters on each tab).
   - **Advisors:** manage the Advisor roster.
   - **Standard schedules:** templates and group assignment for normal students.
   - **Records:** financial records, refunds and activity history.
7. **Administrator:**
   - **Academic terms**, **Course catalogue** (including CSV import) and **Course offerings** (create, edit, publish, duplicate).
   - **Student directory:** activate or deactivate accounts.
   - **Financial records** and **Activity history.**
8. Log out from the account menu in the top-right corner.

## Contribute

Contributions are welcome. Good places to start are the items under [Build Status](#build-status): the Stripe webhook, the extra-hours counting rule, code-splitting the client bundle, and adding a linter.

1. Open an issue describing the bug or idea: the role, steps to reproduce, and expected and actual behaviour. Use test data only.
2. Create a branch per feature (not per person) from `main`, for example `feature/stripe-webhook`.
3. Follow the [Code Style](#code-style): keep authorization and validation on the server, and name the requirement in comments.
4. Add or update tests in `server/test/`, then run `npm run build` and the relevant tests.
5. Open a pull request (merge, do not rebase or force-push), describing the change, the requirement and the test results, with screenshots for UI changes.

Never commit `server/.env`, real credentials, or personal student data.

## Credits

- The **Batates** team, Advanced Computer Lab 2026, German University in Cairo. Individual contributions are recorded in the Git history.
- The course staff of CSEN 704 / DMET 706 for the requirements, the UI/UX workshop slides and the README template.
- Documentation used during development:
  - [React](https://react.dev/learn)
  - [Express](https://expressjs.com/)
  - [Mongoose](https://mongoosejs.com/docs/)
  - [MongoDB transactions](https://www.mongodb.com/docs/manual/core/transactions/)
  - [Node.js test runner](https://nodejs.org/api/test.html)
  - [Vite](https://vite.dev/guide/)
  - [Stripe Checkout](https://docs.stripe.com/payments/checkout) and [Stripe testing cards](https://docs.stripe.com/testing)
  - [Google Calendar API](https://developers.google.com/calendar/api/guides/overview)
  - [Nodemailer](https://nodemailer.com/)
  - [Great Learning: README file guide](https://www.mygreatlearning.com/blog/readme-file/)
- AI assistants were used for parts of the development; the chat logs are submitted separately, as the course requires.
- **To do before submission:** each team member should add any other tutorials, articles or YouTube videos they used, with links. The course requires every online source to be credited.

## License

**ClassRoyale's own code has no license declared yet.** There is no `LICENSE` file, and the team must choose one (for example MIT or Apache-2.0) before the code is reused elsewhere.

Third-party packages keep their own licenses:

| Package | License |
| --- | --- |
| **Stripe** (`stripe` Node library 23.1.0), used for card payments | MIT, as declared in the installed package. The course guidelines name Apache 2.0 for Stripe; Stripe's [terms](https://stripe.com/legal) apply to use of the Stripe service itself. |
| `@hello-pangea/dnd` | Apache-2.0 |
| React, React DOM, Vite, `@vitejs/plugin-react`, Express, Mongoose, `express-session`, `connect-mongo`, `cors`, `express-rate-limit`, ExcelJS, PDFKit, `concurrently`, `mongodb-memory-server` | MIT |
| Nodemailer | MIT-0 |
| `bcryptjs` | BSD-3-Clause |
| `dotenv` | BSD-2-Clause |
| Lucide React | ISC |

The Apache License 2.0 applies to `@hello-pangea/dnd`, whose license and notice files are kept in `node_modules/@hello-pangea/dnd`. The full license text is at <https://www.apache.org/licenses/LICENSE-2.0>. Google Calendar sync is subject to the [Google APIs Terms of Service](https://developers.google.com/terms).

## Detailed implementation reference

The following notes preserve the existing feature contracts, development fixtures and migration guidance. The sections above provide the template-aligned overview; these notes provide deeper operational detail.

> **Note:** these notes were written requirement by requirement as each feature was built. The per-requirement seed scripts they mention (`seed:academic-history`, `seed:wallet`, …) still use the earlier demo accounts such as `advising.student@student.guc.edu.eg`. For current data, use `npm run seed:test-data --workspace=server -- --apply` and the accounts in [`docs/TEST_ACCOUNTS.md`](docs/TEST_ACCOUNTS.md).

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
