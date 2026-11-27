# ClassRoyale | University Schedule Management System

ClassRoyale is the Batates team's academic scheduling portal for the German University in Cairo (GUC). Normal students manage their assigned timetables and group swaps. Advising students, advisors and coordinators build individual schedules from academic records, course availability and approved requests. Administrators maintain the academic data behind those decisions.

[Installation](#installation) · [How to use](#how-to-use) · [Screenshots](#screenshots) · [API reference](#api-reference) · [Tests](#tests) · [Build status](#build-status)

## Motivation

A student who fails a prerequisite can need a different course, a new tutorial group and an advisor's approval before the next term. A timetable alone cannot explain which change is needed or who can approve it. ClassRoyale puts the academic record, scheduling rules, decisions and outstanding work in one place so students and staff can follow a case from its first draft to its processed schedule.

## Build Status

Checked on **27 November 2026** at commit `e70af76` using Node.js 24.15.0 and npm 11.12.1.

| Check | Result |
| --- | --- |
| Client production build | `npm run build` passed. Vite reported a 645.28 kB minified entry chunk (175.52 kB gzip), above its 500 kB warning threshold. |
| Quick server checks | All **23 checks passed** with the five-file command in [Tests](#tests). |
| Full server test run | The runner reported **166 passed and 39 failed**. This environment denied local database and HTTP connections. The installed dependencies also lacked the locked Stripe SDK, and the package registry was unreachable. Several suites stopped during setup. |
| Failures reproduced without a database | Three checks also failed when run separately. Their symptoms are listed below. |
| External services | Live email delivery, Google Calendar authorization and Stripe sandbox checkout still need verification with configured service accounts. |

| Reproducible check | Observed result |
| --- | --- |
| Timetable clashes | The validator accepted the test's overlapping lecture and tutorial when the slot objects lacked group numbers. [Timetable test](server/test/timetableDistribution.test.js) |
| Mandatory-course removal filters | The combined advisor, status and leap-day test expects scalar filters. The service builds MongoDB `$in` filters, and the test fails before it verifies the results. [Directory test](server/test/removalDirectory.test.js) |
| Transcript PDF route | The route reads `request.query.season`. The test's request double omits `query`, so the handler returns 500 where the test expects a PDF. [Transcript access test](server/test/transcriptAccess.test.js) |

The following limitations also affect development and review.

- The catalogue accepts whole credit values from 2 to 12, including odd values. The offering editor requires one weekly slot per two credits, so an odd-credit course can be catalogued but cannot be scheduled as an offering. [Credit validation tests](server/test/courseCreditValidation.test.js)
- Financial records display the request's last update as their date. A later refund or cancellation therefore changes the displayed date. [Financial data contract](docs/p7/P6_CONTRACT.md)
- The team recorded earlier failures in slot-change review, scheduling preferences and atomic seat assignment. Their current database-backed status remains open. The repository's automated checks focus on the server. Browser workflows are checked manually. [Earlier integration notes](docs/p7/CONTEXT.md)

## Code Style

- Use JavaScript ES modules with `import` and `export`. React views use function components and hooks.
- Use `PascalCase` for components and Mongoose models (`ScheduleGrid`, `CourseOffering`), `camelCase` for functions and fields (`draftCreditHours`, `creditHours`), and `UPPER_SNAKE_CASE` for constants (`MAX_TOTAL_HOURS`).
- Keep HTTP handlers in `server/src/routes`, scheduling and payment rules in `services`, schemas in `models` and input checks in `validation`. Group client views by feature.
- Follow the surrounding file's indentation and quotation style. Most JavaScript uses two spaces, single quotes and semicolons. Name server tests `<feature>.test.js` and use `node:test` with `node:assert/strict`.

## Screenshots

These six browser captures show the production-built React client on 27 November 2026. The capture supplied read-only demo responses using the repository's sample users, terms and catalogue. Timetable and transaction values illustrate the views.

| Student sign-in | Processed weekly schedule |
| --- | --- |
| ![GUC email and password fields on the ClassRoyale sign-in page](docs/screenshots/sign-in.png) | ![A normal student's processed schedule with courses arranged by weekday and teaching slot](docs/screenshots/weekly-schedule.png) |
| Students and staff enter through the same sign-in page. | A student sees their group, credits, teaching slots and rooms. |

| Course catalogue | Academic terms |
| --- | --- |
| ![Administrator catalogue showing searchable course codes, credits, seasons and edit actions](docs/screenshots/course-catalogue.png) | ![Academic terms showing teaching dates, advising deadlines and whole-schedule swap deadlines](docs/screenshots/academic-terms.png) |
| An administrator can search for a course, edit it or import a curriculum. | Each term has its own teaching dates and deadlines. |

| Coordinator's pending work | Advising student's wallet |
| --- | --- |
| ![Coordinator dashboard grouping pending and completed requests by type and advisor](docs/screenshots/pending-work.png) | ![Dark-mode wallet showing an EGP balance and the refund that produced it](docs/screenshots/student-wallet.png) |
| Coordinators can see which cases are awaiting action. | Students can trace a balance change to the request that caused it. |

## Tech/Framework Used

| Technology | Role in ClassRoyale |
| --- | --- |
| MongoDB and Mongoose 8.24.4 | Store users, academic records, schedules and financial entries. Transactions coordinate changes spanning multiple records. |
| Express 5.2.1 and Node.js | Serve the JSON API, enforce role checks, process schedule changes and run reminder jobs. |
| React and React DOM 19.3.0, Vite 7.3.6 | Render the role-specific workspaces and build the web client. CSS, Lucide icons and `@hello-pangea/dnd` support the interface. |
| `express-session`, `connect-mongo`, `bcryptjs` and `express-rate-limit` | Persist sign-in sessions, hash passwords and limit password-recovery requests. |
| Nodemailer, Google Calendar API, Stripe Node 23.1.0 | Deliver email, synchronize a student's processed timetable and settle approved extra hours through test-mode Checkout. |
| ExcelJS and PDFKit | Read curriculum workbooks and produce downloadable transcripts. |
| Node.js test runner, `mongodb-memory-server` and Postman | Exercise business rules, database transactions and authenticated HTTP workflows. |

The client calls `/api` on its own origin. In development Vite forwards those calls to Express. Express applies session and role checks before using the services and MongoDB. [Client entry point](client/src/App.jsx) · [API route mounts](server/src/app.js) · [Locked versions](package-lock.json)

## Features

| Area | What users can do |
| --- | --- |
| Accounts and profiles | Sign in by GUC email, view a role-specific profile, change or reset a password by emailed code, and switch between light and dark themes. Administrators can activate or deactivate student accounts. Teaching assistants have a teaching workspace and may be selected as instructors or added to the advisor roster. |
| Terms, courses and offerings | Define teaching dates, deadlines and study groups. Manage courses, prerequisites, credits and semester eligibility. Import CSV/XLSX curricula, build offerings with instructors, capacities and repeated lecture/tutorial/lab meetings, publish them and copy offerings between terms. |
| Standard schedules and group swaps | Coordinators create and assign standard schedules. Normal students can view or print a timetable, compare eligible groups, submit or withdraw a swap, and complete a matching open request from another student. |
| Advising and academic records | Manage advisor membership, assignments and history. Search student directories by academic ID or other filters. View advising reasons, standing, credit-hour allowance, bachelor-project eligibility, completed/current/remaining courses and GPA. View transcripts by attended year or semester, including makeup results, and download the displayed selection as a PDF. |
| Individual schedule design | Students rank day, time and group preferences. Staff build drafts from mandatory and other eligible courses, review prerequisites and bachelor-project companions, choose groups, inspect conflicts and capacities, and track base and extra hours. An advisor can request a mandatory-course removal and a coordinator can decide it. |
| Review and schedule changes | Save an incomplete draft, mark a complete schedule ready for student review, process it, reopen it with a reason and inspect its activity history. Advising students can request or withdraw slot changes. Staff compare alternatives and record decisions. |
| Graduation planning and exit exams | Advisors draft a student's remaining coursework by term and submit the plan for a coordinator's decision. Students can see their available plan and exit-exam status. Coordinators review submitted plans and exit-exam requests. |
| Extra hours and finance | Advisors request extra courses and coordinators decide them. Eligible students can settle approved costs from the wallet, via Stripe test Checkout or through their next installment. Students see their EGP ledger. Staff can search financial records, issue a wallet refund for a paid charge, cancel a deferred charge and export CSV reports. |
| Coordination and notifications | Coordinators monitor pending work. Staff can inspect schedule history and export activity records. The notification inbox tracks schedule, assignment, swap, wallet and request events. Scheduled checks issue advising-deadline reminders and probation-warning emails. |
| Calendar | Students with a processed schedule can connect Google Calendar, synchronize their teaching timetable and disconnect the integration. |

## Code Examples

These five functions are excerpts from the linked source files.

**1. Validate a GUC student ID.** The shared pattern matches an allowed cohort prefix and a four- or five-digit suffix. [Source](server/src/utils/studentId.js)

```js
export function isValidStudentId(studentId) {
  return typeof studentId === 'string' && studentIdPattern.test(studentId);
}
```

**2. Keep a snapshot of each meeting in a group.** Existing schedules retain the weekday, time and room for repeated meetings. [Source](server/src/services/scheduleMeetings.js)

```js
export function snapshotGroup(group) {
  if (!group) return null;
  const meetings = meetingsOf(group).map(({ day, startTime, endTime, room }) => ({ day, startTime, endTime, room }));
  return { groupNumber: group.groupNumber, ...meetings[0], meetings };
}
```

**3. Display preferences in rank order.** Copying the array before sorting preserves its stored order. [Source](server/src/services/schedulingPreferenceSerializer.js)

```js
export function rankedItems(preference) {
  return [...(preference.items ?? [])].sort((left, right) => left.rank - right.rank);
}
```

**4. Calculate the credit load of a draft.** Approved extra hours count only toward the course they cover. A missing allowance yields an unknown remaining balance. [Source](server/src/services/draftCreditHours.js)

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

**5. Calculate the calendar window for a term.** Winter can cross into the next calendar year. Day zero of the next month gives the final day of the permitted start window. [Source](server/src/validation/termValidation.js)

```js
export function seasonStartWindow(season, year) {
  const [[fromMonth, fromOffset], [toMonth, toOffset]] = SEASON_START_WINDOWS[season];
  return {
    from: new Date(Date.UTC(year + fromOffset, fromMonth - 1, 1)),
    to: new Date(Date.UTC(year + toOffset, toMonth, 0)), // day 0 = last day of toMonth
  };
}
```

## Installation

### 1. Install the prerequisites and clone the repository

Use Git, **Node.js 24 with npm** (verified above) and a MongoDB replica set. MongoDB Atlas or a local single-node replica set supports the transactions used by scheduling and finance. For Atlas, create a database user, allow your development machine's address and copy the driver's connection string. For a local installation, configure a replica set and use its name in the connection string. [Atlas connection instructions](https://www.mongodb.com/docs/atlas/connect-to-database-deployment/) · [Local replica set instructions](https://www.mongodb.com/docs/manual/tutorial/deploy-replica-set-for-testing/)

```sh
git clone https://github.com/Advanced-Computer-Lab-2026/Batates.git
cd Batates
npm ci
```

Run commands from the repository root. The root install covers both workspaces. In Windows PowerShell, `npm.cmd` can be used if script execution policy blocks `npm.ps1`.

### 2. Configure the server

Create `server/.env`. Generate a private session secret once with the following command.

```sh
node -p "require('node:crypto').randomBytes(32).toString('hex')"
```

```dotenv
MONGODB_URI=mongodb://localhost:27017/classroyale_demo?replicaSet=rs0
SESSION_SECRET=replace-with-the-generated-secret
PORT=5000
CLIENT_ORIGIN=http://localhost:5173
NODE_ENV=development
```

The example assumes a local replica set named `rs0`. For Atlas, replace the entire URI and include the name of a dedicated demo database. Keep secrets in the Git-ignored environment file.

| Optional integration | Configuration |
| --- | --- |
| Email | Set `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` and `MAIL_FROM` using your mail provider's values. Password recovery, advisor membership emails and probation warnings use this transport. |
| Card payments | Set `STRIPE_SECRET_KEY` to a Stripe sandbox key beginning with `sk_test_`. The API creates hosted Checkout sessions and checks the returned session with Stripe when the student comes back. |
| Google Calendar | Enable the Google Calendar API and create a web OAuth client. Set `GOOGLE_CALENDAR_CLIENT_ID`, `GOOGLE_CALENDAR_CLIENT_SECRET` and `GOOGLE_CALENDAR_REDIRECT_URI`. Register that same redirect URI with Google, e.g. `http://localhost:5000/api/calendar/google/callback`. Set `CALENDAR_ENCRYPTION_KEY` to a separate 32-byte hex key generated with the command above. |

### 3. Load the demo accounts and schedules

Run this against the dedicated demo database. The first command previews the changes. The second backs up collections to `server/seed-backups/`, rebuilds the managed scenarios, resets the sample accounts' passwords and regenerates the account sheet. The seed includes a shared **demo-only** password and writes the chosen value into that sheet. [Demo accounts and scenarios](docs/TEST_ACCOUNTS.md)

```sh
npm run seed:test-data --workspace=server
npm run seed:test-data --workspace=server -- --apply
```

### 4. Start the portal

```sh
npm run dev
```

Open the [portal](http://localhost:5173) and check [API health](http://localhost:5000/api/health). An initialized API returns `{"status":"ok","database":"configured"}`. Keep the terminal open while using the app. To use a different API port, set `PORT` for Express and `API_PROXY_TARGET` for the Vite process. `npm run build` writes the client to `client/dist`. `npm start` runs the API.

## API Reference

The default API base URL is `http://localhost:5000/api`. Paths below are relative to that base. Send JSON with `Content-Type: application/json`. After login, retain the `classroyale.sid` cookie for subsequent requests. The user's role controls which routes are available.

| Method and path | Access | Input or result |
| --- | --- | --- |
| `GET /health` | Public | Returns API status and database configuration status. |
| `POST /auth/login` | Public | Send `{"email":"…","password":"…"}`. Returns the user's ID, name, email and role and sets the session cookie. |
| `GET /profile/me` | Signed-in user | Returns the current account's `profile`. |
| `GET /student-schedule/me/current` | Normal or advising student | Returns the student's current schedule view. |
| `GET /swap-requests/eligible` | Normal student | Lists open requests the student can complete. |
| `GET /student-schedule/me/swap-destinations` | Normal student | Returns the current group and eligible destinations. Use each destination's `id` when creating a swap request. |
| `POST /swap-requests` | Normal student | Send `desiredGroups` as an array of eligible schedule-template IDs. A successful request returns 201. |
| `GET /academic-history/me/transcripts` | Advising student | Returns the attended academic years in `years`. |
| `GET /academic-history/me/transcripts/:academicYear/pdf` | Advising student | Downloads the selected year, e.g. `2025-2026`. An optional `season` query selects a single semester. |
| `GET /wallet/me` | Advising student | Returns `wallet.balanceMinor` in piastres, currency and transaction count. 100 piastres = 1 EGP. |
| `GET /wallet/me/transactions?limit=20` | Advising student | Returns newest-first `transactions` and `nextCursor`. Pass the cursor as `before` for the next page. |
| `GET /workflow-dashboard` | Coordinator | Returns student workflow states, blocking steps and pending requests. |
| `GET /extra-hours-financial-records/export` | Coordinator or administrator | Downloads matching financial records as CSV. |
| `POST /auth/logout` | Signed-in session | Ends the session and returns 204. |

The source lists every mounted route and its handler. The Postman collection exercises login, protected reads, validation and logout in order. [Route index](server/src/app.js) · [Postman collection](docs/postman/ClassRoyale.postman_collection.json)

## Tests

Run the server tests from the root after installing dependencies. Set `MONGODB_URI` to a dedicated test deployment that permits creation and cleanup of temporary databases. Some suites start their own MongoDB replica set using `mongodb-memory-server`. Its first run may need to download a MongoDB binary.

```sh
node --test --test-concurrency=2 "server/test/*.test.js"
```

For a short check that runs without MongoDB, use the following command. The table describes individual expectations covered by these files.

```sh
node --test server/test/studentId.test.js server/test/termValidation.test.js server/test/studyGroups.test.js server/test/draftCreditHours.test.js server/test/csvExport.test.js
```

| Test case | Expected behavior |
| --- | --- |
| [Student ID](server/test/studentId.test.js) | An allowed cohort prefix and a four- or five-digit suffix pass. An invalid prefix or length fails. |
| [Term dates](server/test/termValidation.test.js) | A term can start only within the calendar window for its named season and year. |
| [Study groups](server/test/studyGroups.test.js) | A coordinator can assign students only to a group configured for that term. |
| [Draft credit totals](server/test/draftCreditHours.test.js) | Selecting or removing courses updates selected, approved extra and remaining hours. |
| [CSV punctuation](server/test/csvExport.test.js) | Commas, double quotes and line breaks are escaped so each value stays in one cell. |
| [Empty CSV export](server/test/csvExport.test.js) | An empty result still produces the column headers. |

**Postman smoke test.** Start the seeded app, import the collection and set `baseUrl` to `http://localhost:5000`. Override `email` with `mohamed.saleh@student.guc.edu.eg` and set `password` to the shared demo password from the account sheet. Run all nine requests in order with the cookie jar enabled. The collection checks successful login and read access, a `400` for `limit=0`, a `204` on logout and a `401` when reopening the protected profile. [Collection](docs/postman/ClassRoyale.postman_collection.json) · [Account sheet](docs/TEST_ACCOUNTS.md)

## How to Use?

Accounts must already exist. After seeding, use one of the emails below and the shared demo password. The Winter 2026 fixture sets the whole-schedule swap deadline to **5 December 2026** and the advising deadline to **12 December 2026**. The portal evaluates deadlines against the current date. [Demo account sheet](docs/TEST_ACCOUNTS.md)

| Sign in as | Try this workflow |
| --- | --- |
| Normal student · `ahmed.mostafa@student.guc.edu.eg` | Open **My schedule** to see the processed timetable and group. Open **Swap requests → Swap groups** to compare destinations. Use **Open requests for my group** to inspect a matching swap or **My swap requests** to track your own. |
| Advising student · `mohamed.saleh@student.guc.edu.eg` | Open **Academic history → View transcripts**, choose an academic year, then a semester or **Full academic year**. Select **Download PDF**. Open **My wallet** to see the latest refund and resulting balance. |
| Advisor · `karim.adel@guc.edu.eg` | Open **Student directory**, find an assigned advising student and open their details. Check their credit allowance and preferences, then open the schedule to review mandatory courses and choose eligible groups. |
| Coordinator · `nadia.sherif@guc.edu.eg` | Open **Pending work** to identify outstanding cases. In **Requests → Removals**, search by student ID, filter by status and open a request to review its reason before recording a decision. |
| Administrator · `mona.fawzy@guc.edu.eg` | Open **Academic terms** to inspect the teaching dates and deadlines. Use **Course catalogue** to look up a course, then **Course offerings** to inspect its groups or publication state for a term. |

## Contribute

1. Choose a feature, failing check or documentation correction. For a bug, record the role, term, steps to reproduce and expected outcome using demo data.
2. Create a feature branch from the current `main`. Keep changes to the affected workflow and follow its naming and module conventions.
3. Run the relevant server tests and `npm run build`. For UI changes, test the affected role and attach a screenshot with sample data.
4. Open a pull request against `main`. Identify the course requirement, explain the change and report the checks you ran. [Repository and pull requests](https://github.com/Advanced-Computer-Lab-2026/Batates/pulls)

## Credits

- The **Batates / ClassRoyale team** built the portal for the German University in Cairo's Advanced Computer Lab (CSEN 704 / DMET 706). Individual contributions are recorded in the [repository history](https://github.com/Advanced-Computer-Lab-2026/Batates/graphs/contributors).
- The assignment's *ACL Course Information*, section 6.3.3 (page 8), defines the README grading criteria. The section order follows [Great Learning's README guide](https://www.mygreatlearning.com/blog/readme-file/).
- Framework and test references credited by the project include [React](https://react.dev/learn), [Express](https://expressjs.com/), [Mongoose](https://mongoosejs.com/docs/) and the [Node.js test runner](https://nodejs.org/api/test.html).
- Integration and setup references include [Stripe Checkout](https://docs.stripe.com/payments/checkout), [Google Calendar](https://developers.google.com/workspace/calendar/api/guides/overview), [Nodemailer SMTP](https://nodemailer.com/smtp/) and the [MongoDB manual](https://www.mongodb.com/docs/manual/).
- Contributors should credit the original URL and describe what they used when adding third-party examples, tutorials or YouTube videos. The repository contains no recorded video attributions.

## License

The team has not declared a license for ClassRoyale's own code in the repository or its workspace manifests. Contact the maintainers before redistributing the application. The third-party packages carry their own license terms.

| Package or component | License |
| --- | --- |
| `@hello-pangea/dnd` | **Apache License, Version 2.0**. [Full Apache 2.0 license](https://www.apache.org/licenses/LICENSE-2.0) · [Package notice](https://github.com/hello-pangea/dnd/blob/main/LICENSE) |
| Stripe Node SDK (`stripe` 23.1.0) | **MIT**, as declared by the locked package. [Stripe SDK license](https://github.com/stripe/stripe-node/blob/master/LICENSE) |
| React, React DOM, Vite, Express, Mongoose, ExcelJS, PDFKit and the MongoDB test helper | MIT |
| `dotenv` / `bcryptjs` / Nodemailer | BSD-2-Clause / BSD-3-Clause / MIT-0, respectively |
| Lucide React | ISC, with MIT notices for icons derived from Feather |

See the [dependency lockfile](package-lock.json) for the resolved packages and their license identifiers.
