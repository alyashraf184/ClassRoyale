# Batates University Schedule Management System

MERN application for the GUC University Schedule Management System. Current Sprint 1 scope includes login, logout, email OTP password reset, role-appropriate profiles, and in-app notifications.

## Requirements

- Node.js 20.19 or newer
- npm
- MongoDB running locally, or a MongoDB connection URI

## Getting started

1. Install dependencies from the project root:

	```sh
	npm install
	```

2. Configure `server/.env` from `server/.env.example`. Set a unique `SESSION_SECRET`, your `MONGODB_URI`, and SMTP settings. For Gmail, `SMTP_PASS` must be a Google App Password, not your normal account password. Keep `.env` private; it is ignored by Git.

	From the project root in PowerShell:

	```powershell
	Copy-Item server/.env.example server/.env
	node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
	```

	Use the generated value for `SESSION_SECRET` in `server/.env`. The template uses `mongodb://127.0.0.1:27017/batates`, which requires a local MongoDB server. If you use MongoDB Atlas, replace `MONGODB_URI` with your Atlas connection URI. Restart `npm run dev` after changing `.env`.

3. Start the React client and Express API:

	```sh
	npm run dev
	```

4. Open `http://localhost:5173`. The page reports whether the API is reachable. The API health endpoint is `http://localhost:5000/api/health`.

In PowerShell, use `npm.cmd` instead of `npm` if script execution policy blocks `npm.ps1`.

If Atlas startup fails with `querySrv ECONNREFUSED`, the DNS resolver is refusing the cluster lookup. Set `DNS_SERVERS=1.1.1.1,8.8.8.8` in `server/.env` to use those resolvers for the API's DNS queries, then restart `npm run dev`. Omit this setting to use your system DNS (or use your network's approved DNS server addresses).

## Local test accounts

With MongoDB running, set a temporary development password and seed the test users from the project root:

```powershell
$env:SEED_PASSWORD = "DevTestPass123!"
npm.cmd run seed --workspace=server
```

All seeded accounts use that password. The script creates active accounts for each role and one inactive student account. Passwords are stored as hashes. The script refuses to run when `NODE_ENV=production`; these fake accounts are for local development only. In Compass, refresh the `batates` database and open the `users` collection. Run the seed command again whenever you want to reset these accounts to the chosen test password.

## Project layout

- `client/` - React UI and Vite development server
- `server/` - Express API and Mongoose connection setup
- `server/.env.example` - local configuration template

Authentication endpoints include `POST /api/auth/login`, `POST /api/auth/logout`, and `GET /api/auth/me`. Sessions are stored in MongoDB and use an HTTP-only cookie. The login API expects existing seeded/database users; no signup endpoint is provided.

Signed-in users can open their own profile from the account menu. `GET /api/profile/me` resolves the profile only from the current session. Student fields live under `studentProfile`; non-student profiles omit those fields. To populate the existing local demo students without changing their passwords, run `npm.cmd run seed:profiles --workspace=server`.

Signed-in users can open recent notifications from the bell or view all notifications on the notifications page. `GET /api/notifications?limit=5` returns the recent list; `GET /api/notifications` returns all of the signed-in user's notifications; `PATCH /api/notifications/:notificationId/read-state` changes one notification's read state. Notification queries and updates are scoped to the active session. Seed local demo notifications with `npm.cmd run seed:notifications --workspace=server`; this command preserves existing read states.

## Advisor membership (requirements 11–13)

Coordinators can open **Administration → Advisors**, between Student directory and Standard schedules, and choose **Add advisor**. Enter an existing Advisor's `@guc.edu.eg` email; the stored full name appears automatically before adding. Unknown accounts, incorrect roles, inactive accounts and duplicate memberships cannot be added. Accounts and credentials must already exist; this flow does not create login accounts.

The Coordinator-only API exposes `GET /api/advisors`, `GET /api/advisors/lookup?email=...`, `POST /api/advisors`, and `PATCH /api/advisors/remove`. Both mutations accept `{ "email": "advisor@guc.edu.eg" }`. Membership lives in `advisor_memberships`, separately from account activation, and records each adding/removing Coordinator and time. Existing Advisor accounts and seeded assignments do not automatically become roster memberships; add them through this flow.

Choose **Remove by email**, or **Remove** on an Advisor's row, to look up their name and confirm removal. The confirmation shows their assigned advising-student count. Removal retains the account, role, current student references, schedules and historical actions; the Coordinator can reassign those students separately in Student directory. It removes the Advisor from the active roster and blocks Advisor actions protected by the shared `requireRole('advisor', ...)` guard. Login and personal account access remain governed by account activation. Re-adding restores membership without erasing earlier entries. Inactive accounts can also be removed.

Every successful addition or removal sends the Advisor a membership email using the existing SMTP configuration. Delivery status is stored in the same history entry as the membership change. A mail failure does not undo the change: **Membership emails awaiting delivery** displays pending/failed messages, including removal messages, with **Retry email** and **Refresh emails** actions. Coordinator-only endpoints are `GET /api/advisors/email-notifications` and `POST /api/advisors/email-notifications/:eventId/retry`. Already-sent emails and duplicate membership requests do not send again; concurrent retry attempts share an atomic delivery claim. After an interrupted send, a claim can be retried after one minute. Retries are explicit, not a background job. SMTP acceptance is recorded as sent; it does not prove inbox delivery, and a process interruption after SMTP acceptance but before saving can require a resend with the same Message-ID.

For local tests with fake GUC addresses, set `ADVISOR_EMAIL_TEST_RECIPIENT=your-test-inbox@example.com` in your private `server/.env` and restart the server. It redirects membership emails only in development; production always sends to the Advisor's GUC email. `OTP_TEST_RECIPIENT` continues to affect password emails only. Without the membership override, membership mail goes to the Advisor's registered GUC address. Automated tests capture mail without contacting an SMTP server.

Run `npm.cmd run test:advisors --workspace=server` with local MongoDB on port 27017. The integration tests create and remove a uniquely named temporary database; they do not load `server/.env` or modify the application database.

## Advisor assignment (requirement 14)

As a Coordinator, open **Administration → Student directory → View** on an Advising Student. **Advisor assignment** displays the current Advisor's name and email, lets you select an active account on the advising roster, and provides **Assign advisor** or **Reassign advisor**. Add eligible Advisors through the Advisors tab first. Normal Students and Administrators do not receive assignment controls. The directory's Advisor column updates after saving.

Assignment history records the previous Advisor, new Advisor, acting Coordinator and timestamp, with name/email snapshots. Updating the current Advisor and appending history are one atomic student-document update. Only `studentProfile.assignedAdvisor` changes within the profile: schedules, workflow state, requests, plans and historical authorship are preserved. Existing profile views resolve the new Advisor automatically. Legacy assignments are supported; their previous Advisor is recorded on the first change, but earlier unrecorded dates/actions cannot be reconstructed.

Coordinator-only endpoints are `GET /api/students/:id/advisor-history` (newest first) and `PATCH /api/students/:id/advisor`. The mutation accepts `{ "advisorId": "...", "expectedAdvisorId": null, "expectedAssignmentVersion": 0 }`. Use the current Advisor ID (or null) and version from `GET /api/students/:id`. Conflicting changes return 409; **Reload student details** refreshes the current assignment before trying again. Choosing the same Advisor is a no-op. The shared advisor integration command above also checks assignment permissions, eligibility, preservation, concurrency, legacy records and the student's profile.

## Student views assigned advisor (requirement 15)

As an Advising Student, open the account menu and choose **My profile**. **Student information** displays **Advisor name** and **Advisor GUC email**; the email is a mail link. Unassigned students see **No advisor assigned yet**. Opening the profile fetches the current assignment; use **Refresh profile** to see a Coordinator's reassignment while already viewing the page.

The existing `GET /api/profile/me` endpoint resolves identity from the active session and returns only the current user's profile. Student-supplied IDs cannot select another student's advisor. No additional account, roster membership or assignment history is exposed to the student. The advisor integration tests cover unassigned students, assignment and reassignment details, authentication and session ownership.

## Advisor's advising-student list (requirement 50)

As an Advisor with active advising membership, open **Account menu → Advising students**. The list includes all Advising Students, including other Advisors' students, unassigned students and inactive student accounts; Normal Students are excluded. It shows full name, GUC email, academic student ID (including IDs such as `64-12345`), major, semester, assigned Advisor's name/email, workflow status, blocking step and last update time. **Refresh list** fetches current assignment and workflow data.

`GET /api/advising-students` requires an active Advisor account and active advising membership. It returns a summary only, without credentials, schedules or private plan/history data. Workflow status and blocking step are read from existing workflow fields; this directory does not calculate new transitions or let Advisors overwrite status. Missing status is **Not available**, missing assignment is **Not assigned**, and missing blocking step is **None recorded**. The list does not restrict results to the signed-in Advisor's students. Search, combined filters and opening advising details belong to requirements 51–53.

Run the shared `test:advisors` command to verify directory authorization, cross-Advisor visibility, required fields, missing data, refresh behavior and membership revocation alongside requirements 11–15.

## Advisor searches advising students (requirement 51)

On **Advising students**, enter an academic student ID (for example `64-12345`), full name or GUC email, then click **Search** or press Enter. Partial and case-insensitive matching covers all Advising Students, including students assigned to other Advisors and unassigned students. It never includes Normal Students. Results retain the directory's Advisor and workflow columns; **Refresh list** keeps the applied search. **Clear search** restores the full list. Empty results provide a clear message.

The directory endpoint accepts `?search=...` (up to 200 characters). Blank/whitespace input returns the full list. Search uses the stored academic student ID, not MongoDB's internal ID, and treats regex punctuation as literal text. No strict ID-format restriction is imposed because the workbook's `XX-XXXX` label and `64-12345` example differ. Combined filters and opening advising details remain requirements 52–53.

## Combined advising-student filters (requirement 52)

Choose **Advisor**, **Major**, **Advising reason**, **Schedule status** and/or **Pending-request type**, then click **Apply search and filters**. All active selections and search are combined using AND. The Advisor dropdown supports **My assigned students**, any listed Advisor (including removed Advisors with current assignments), and **Unassigned students**. No selection restricts the list to the signed-in Advisor by default. **Clear search** keeps applied filters; **Clear all search and filters** clears both the search and all filters. Refresh retains applied selections.

`GET /api/advising-students/filter-options` returns options across the full advising population, not just the current results. The directory accepts `advisor` (User ID, `me`, or `unassigned`), `major`, `advisingReason`, `workflowStatus` and `pendingRequestType`. Major and status use exact stored values. Reasons use `studentProfile.advisingReasons`, an array with `probation`, `failed_courses`, `unattended_courses`, `undeclared_major` and/or `transfer`, following requirement 59's comments. Missing reasons are not inferred from academic-standing text.

Pending-request filtering uses the new `AdvisingRequest` summary model in `advising_requests`: `student`, `type`, `status`, `sourceModel`, `sourceId`. Types are `slot_change`, `mandatory_course_removal`, `extra_credit_hours`, `graduation_plan`, and `exit_exam`. Only `status: 'pending'` matches; terminal statuses are `approved`, `rejected`, `withdrawn`, and `expired`. The unique source identity prevents duplicate projections, and each student appears once even with multiple matching requests. Private graduation-plan drafts must not enter this shared projection. No request content or authorship is exposed by the directory.

**Integration dependency:** this repo has no request-creation workflows yet. Their future implementations must upsert this projection from an actual submitted request and update it on every decision/withdrawal/expiry. The reason field must likewise be populated by the academic/advising data producer. Legacy students without these records remain visible in the unfiltered list but cannot match reason/pending-type filters. Missing request data does not establish that a student has no pending requests; consequently there is no inferred “no pending requests” filter. The integration tests supply explicit reason and request records to verify all five filters, combinations, clearing, cross-Advisor access and request lifecycle changes without modifying the application DB.

## Open advising-student details (requirement 53)

On **Advising students**, click **View details** on any result, including a student assigned to another Advisor or an unassigned student. The page shows identity, academic student ID, major, current semester, academic standing, advising reasons, assigned Advisor's name/email, workflow status, blocking step and last update time. When available, the **Last processed schedule** shows the recorded term, processing date, group, courses, credit hours and component slots. It is a processed snapshot, not an unfinished draft or a transcript. Missing data is stated explicitly.

**Back to results** restores the retained list, applied search/filters and unsaved input selections, with scroll position and keyboard focus returned to the student's button. **Refresh details** reloads the selected student. Detail loading uses cancellation when leaving or changing students, and errors preserve the Back action.

`GET /api/advising-students/:id` uses the same active Advisor-account and membership checks as the list and requires an Advising Student target. Access does not depend on current assignment. The response explicitly selects and maps permitted fields, excluding credentials, assignment-change history, request content, private plans and internal schedule metadata. There are no reassignment, status-change or request-decision controls here; their independent authorization rules continue to apply.

The academic-history/transcript, scheduling-preference and graduation-plan modules are not implemented in this checkout. Their future read pages should connect here under their own role, assignment and creator-privacy rules; requirement 53 does not invent their data, credit-hour calculations or bachelor-project eligibility. The shared integration tests verify cross-Advisor opening, prohibited targets and callers, missing information, processed schedules, private-field exclusion, read-only behavior and membership revocation.

## Academic history (requirement 54)

An Advising Student opens **Account menu → Academic history** and sees only their own history. An Advisor with active advising membership opens **Advising students → View details → View academic history**; **Back to advising details** returns to the same student, and **Back to results** still restores the list. A Coordinator opens **Administration → Student directory → View** on an Advising Student and chooses **View academic history**. Normal Students and Administrators have no entry point. The page shows the assigned Advisor's name and email, major, GPA, completed hours and current semester, followed by **Completed courses** (with grade and a Passed/Failed result), **Current courses** and **Remaining courses** (credit hours, prerequisites, offering seasons and recommended semester). Missing data is stated explicitly, and **Refresh** reloads it.

`GET /api/academic-history/me` is for the `advising_student` role only and resolves the student from the active session; it never accepts an ID from the client. `GET /api/academic-history/students/:id` requires a Coordinator, or an Advisor who passes the shared `requireRole('advisor', ...)` membership check. Access does not depend on assignment, and inactive advising students remain viewable, as in requirement 50. An invalid ID or a target that is not an Advising Student returns 404 `Advising student not found.` Other roles receive 403 and signed-out callers 401. Both endpoints return `{ academicHistory: { student, summary, programFaculty, completed, current, remaining } }` with explicitly mapped fields only: no credentials, assignment history, schedules or raw documents.

Records live in the new `academic_records` collection (`server/src/models/AcademicRecord.js`); the User model is unchanged. Each document is one attempt of one course: `student`, `course`, snapshots `courseCode`, `courseName` and `creditHours`, optional `term` plus `termName`, `status` (`completed` or `current`) and `grade`. Grades use the GUC scale from 0.7 (best) to 5.0, are required for `completed` records and rejected on `current` ones. **Integration dependency:** this repo has no transcript or registration producer yet. A future producer should insert a `current` record when a course is registered, then set it to `completed` with the final grade; a failed attempt stays `completed`, and a retake is a new record rather than an overwrite. Write through the model (`create`/`save`) so the grade rules are validated, set `term` when the Term exists, and always fill `termName` so ordering survives term edits. Completed courses are listed newest term first, using the linked term's start date, then a `Season Year` term name.

The rules are named constants in `server/src/services/academicHistoryService.js`. An attempt is passed when its grade is at most `PASSING_GRADE_MAX` (4.0). GPA is the credit-hour-weighted average of every completed attempt, including failed attempts and retakes, rounded to two decimals; it is `null` (shown as **Not available**) without completed attempts. Set `GPA_COUNTS_EVERY_ATTEMPT` to `false` to count only each course's latest attempt. Completed hours add the credit hours of passed courses, counting a course once even when it was passed more than once. Remaining courses are the catalogue courses of the student's program that are neither passed nor current, so a failed course remains; they are sorted by recommended semester, then code, and each prerequisite is flagged as passed or not.

The catalogue groups courses by `faculty` (`MET` or `DMET`), while `studentProfile.major` is free text. `MAJOR_TO_FACULTY` in the same service is the only link, compared case-insensitively: `Computer Science`, `CS` and `MET` map to `MET`; `DMET` maps to `DMET`. A missing or unlisted major returns `programFaculty: null` and an empty remaining list, and the page says the remaining courses cannot be determined. Add new majors to that mapping.

Seed demo data for `advising.student@student.guc.edu.eg` with `npm.cmd run seed:academic-history --workspace=server` after the account seed. It adds completed records (including a failed attempt and its retake) and current records, and inserts a few demo MET courses only when their codes are missing; existing courses, records and users are never modified, and the script refuses to run in production. Run `npm.cmd run test:academic-history --workspace=server` with local MongoDB on port 27017; like the advisor tests it uses a uniquely named temporary database. It covers own access, cross-student refusal, Advisor membership, Coordinator access, prohibited callers and targets, GPA and completed hours with a failed and a retaken course, remaining-course rules, empty histories, private-field exclusion and record validation.

## Transcripts (requirement 55)

Every role reaches transcripts from the academic-history page of requirement 54 by choosing **View transcripts**: an Advising Student through **Account menu → Academic history**, an Advisor through **Advising students → View details → View academic history**, and a Coordinator through **Administration → Student directory → View → View academic history**. The page lists the student's attended academic years in an **Academic year** select, newest first, and opens the most recent one; a student without results sees **No transcripts available yet**. Each transcript shows the student's name, ID and major, then one block per attended term in Winter, Spring, Summer order. A block lists the regular results (course code, name, credit hours, grade and a Passed/Failed result), **First makeup** and **Second makeup** tables only where the student sat one, and the term's totals; the academic year's totals close the page. **Refresh** reloads the list and the transcript, **Print** opens the browser's print dialog with the controls hidden, and **Back to academic history** returns to the history page.

The endpoints extend the requirement 54 router and reuse its access rules unchanged. `GET /api/academic-history/me/transcripts` returns `{ years: [...] }` and `GET /api/academic-history/me/transcripts/:academicYear` returns `{ transcript }`; both are for the `advising_student` role only and resolve the student from the active session, never from a client-supplied ID. `GET /api/academic-history/students/:id/transcripts` and `GET /api/academic-history/students/:id/transcripts/:academicYear` require a Coordinator, or an Advisor with active advising membership, and an Advising Student target; any other target or an invalid ID returns 404 `Advising student not found.` The academic year must look like `2025-2026` with the second year one above the first, otherwise 400. A valid year without results returns 404 `No transcript for this academic year.` Other roles receive 403 and signed-out callers 401. A transcript is `{ student: { fullName, studentId, major }, academicYear, seasons, totals }`; each season has `season`, `termName`, `regular`, `totals`, and `firstMakeup` / `secondMakeup` only when they have results. Fields are mapped explicitly, without credentials, emails, internal IDs or raw documents.

The academic-year rule is the single helper `academicYearFor` in `server/src/services/academicHistoryService.js`: Winter Y belongs to `Y-(Y+1)`, while Spring Y and Summer Y belong to `(Y-1)-Y`. Winter 2025, Spring 2026 and Summer 2026 therefore form `2025-2026`, and Spring 2025 belongs to `2024-2025`. Season and year come from the record's linked Term, falling back to a `Season Year` term name such as `Winter 2025`. Records whose season and year cannot be determined this way are excluded from transcripts and from the year list, although they still appear in the academic history. Only `completed` records appear; current courses have no result yet and do not make a year attended.

`academic_records` gained an `examPeriod` field: `regular` (the default), `first_makeup` or `second_makeup`. Documents written before the field existed are read as `regular`, so requirement 54 results for existing data are unchanged. **Integration dependency:** a future results producer should write the term's exam result as `regular`, and insert each makeup result as a new `completed` record with the same `course`, the `term`/`termName` of the term whose makeup it is, and the matching `examPeriod`; it should not overwrite the regular record. A makeup is one more attempt under the requirement 54 rules: every result counts in the credit-hour-weighted GPA (unless `GPA_COUNTS_EVERY_ATTEMPT` is changed), and a course passed in a makeup counts once toward completed hours and leaves the remaining list. Transcript totals use the same constants: GPA covers every result in the term or year, credit hours attempted count each course once per term however often it was examined, and credit hours earned count each passed course once. The academic-history list shows makeup attempts as additional completed rows.

`npm.cmd run seed:academic-history --workspace=server` now also gives the demo Advising Student a Spring 2025 course that is failed in the regular exam and the first makeup and passed in the second makeup. The demo data spans `2023-2024` (Winter, Spring and Summer) and `2024-2025`; the script stays idempotent, treats records seeded before `examPeriod` as regular, and does not create terms. Run `npm.cmd run test:transcripts --workspace=server` with local MongoDB on port 27017; it uses a uniquely named temporary database and covers access for every role, the attended-year list, the Winter/Spring boundary, makeup sections, exclusion of current and undated records, totals and GPA, invalid and unattended years, private-field exclusion and the unchanged requirement 54 response. Run `test:academic-history` alongside it.

## Transcript PDF download (requirement 56)

On the transcript page of requirement 55, choose an **Academic year** and click **Download PDF** beside the select. An Advising Student reaches it through **Account menu → Academic history → View transcripts**, an Advisor through **Advising students → View details → View academic history → View transcripts**, and a Coordinator through **Administration → Student directory → View → View academic history → View transcripts**. The button is enabled only while a transcript is displayed, shows **Preparing PDF…** while the file is produced, and saves `transcript-<student ID>-<academic year>.pdf`; a failure is shown beside the button. **Print** (previously **Download / print**) still opens the browser's print dialog.

`GET /api/academic-history/me/transcripts/:academicYear/pdf` is for the `advising_student` role only and always produces the session user's transcript; it never accepts a student ID from the client. `GET /api/academic-history/students/:id/transcripts/:academicYear/pdf` requires a Coordinator, or an Advisor with active advising membership, and an Advising Student target. Both routes run the same year validation and student lookup as the JSON transcript routes, so every refusal is the same JSON response: 400 for an invalid academic year, 404 `Advising student not found.` or `No transcript for this academic year.`, 403 for other roles and 401 when signed out. Success returns `Content-Type: application/pdf`, `Content-Disposition: attachment` with the file name reduced to letters, digits, `-` and `_` (a missing student ID becomes `student`), and `Cache-Control: no-store`.

The PDF is generated on the server by `server/src/services/transcriptPdfService.js` from exactly the object the transcript screen displays, so both always agree: the student's name, academic ID and major, the academic year, each attended term in Winter, Spring, Summer order with its results, **First makeup** and **Second makeup** tables only where present, and the term and year totals as already computed by the transcript builder. Nothing is recalculated and no email, internal ID or other field is added. The file is rendered completely in memory before the response starts, so a rendering failure is a JSON error rather than a broken download. Pages are A4 with repeated table headers on page breaks, `Page X of Y`, and the generation time in Cairo time.

Every copy is marked **Unofficial copy**: it is an advising aid, not a certified university transcript. The server workspace gains one dependency, `pdfkit`, installed by the normal `npm install`. The PDF uses pdfkit's built-in Helvetica fonts, which cover Latin characters only; names in other scripts, such as Arabic, will not print correctly until a font file is embedded. Missing values print as `—`.

Run `npm.cmd run test:transcript-pdf --workspace=server`. Its rendering tests need no database; the route tests need local MongoDB on port 27017 and use a uniquely named temporary database. They cover own download, cross-student refusal, Advisor membership, Coordinator access, prohibited callers and targets, response headers and file names, the PDF signature, invalid and unattended years answered as JSON, and the unchanged requirement 55 routes. Run `test:academic-history` and `test:transcripts` alongside it.

## Scheduling preferences (requirement 57)

As an Advising Student, open **Account menu → Scheduling preferences**. Choose a **Term**; the page opens on the term that is still open for advising and shows **Open until** the deadline date **, 23:59 (Cairo time)**, or **The advising deadline has passed — view only**. Use **Add preference** to pick a type and its details, order the list with **Move up** / **Move down** (priority 1 is the most important), **Remove** what you no longer want, optionally write a note of up to 500 characters, then **Save preferences**. The page confirms the save and shows the **Last updated** time. If the preferences were changed in another tab or the deadline passed meanwhile, the save is refused with the reason and a **Reload preferences** button. After the deadline the saved set stays visible but cannot be edited. Other roles have no menu item.

All endpoints are under `/api/scheduling-preferences`, require the `advising_student` role (every other role receives 403, signed-out callers 401) and always act on the session user: no route accepts a student ID, so a student can only ever read and write their own preferences. `GET /me/terms` lists the terms that have not ended, newest first, as `{ id, name, advisingDeadline, isOpen, hasPreferences }`. `GET /me/terms/:termId` returns `{ term, isOpen, preferences, options }`: `preferences` is `null` or `{ items, note, version, submittedAt, updatedAt }` with items ordered by rank, and `options` holds the allowed days and the term's published offerings with their groups (course code and name, group type and number, day and times; no capacity, assigned counts, rooms or instructors). `PUT /me/terms/:termId` takes `{ items, note, expectedVersion }` and creates or replaces the whole set in one atomic update. Send `expectedVersion: 0` for the first save and the returned `version` afterwards. It answers 400 with `fieldErrors` for invalid input (`items` for the list, `items.<index>` for one item, `note`), 404 `Term not found.` for an invalid, unknown or ended term, 409 `The advising deadline for this term has passed. Preferences can no longer be changed.` and 409 `Your preferences were changed elsewhere. Reload and try again.` for a stale version. There is no delete endpoint: saving an empty list with an empty note clears the preferences while the term is open.

The deadline rule is the single helper `isAdvisingOpen(term, now)` in `server/src/services/advisingDeadlineService.js`. Preferences can be created or changed up to and including the term's advising-deadline date, that is until 23:59:59 Cairo time on that date, and are read-only from Cairo midnight. The current Cairo date is computed with `Intl` and the `Africa/Cairo` time zone, so Egypt's daylight saving time is followed without a hard-coded offset. A term stops being listed once its end date has passed in Cairo.

Preferences live in the new `scheduling_preferences` collection, one document per student and term (unique index), with a `version` for concurrent edits. Each of the at most 20 items has a `type` and a `rank`: `prefer_day`, `avoid_day` and `day_off` need a `day`; `prefer_time_range` and `avoid_time_range` need `startTime` and `endTime` as 24-hour `HH:MM` with the start before the end, and an optional `day` (none means any day); `preferred_group` needs a `courseOffering`, `groupType` (`Lecture`, `Tutorial` or `Lab`) and `groupNumber`. Days are the teaching days Saturday to Thursday. Ranks must be exactly 1..N without gaps or duplicates, and the server stores the list in that order. The same item cannot be listed twice. Contradictions are refused on the lower-priority item: a day both preferred and avoided, a day off that is also a preferred day or carries a preferred time range, and a preferred and an avoided time range that overlap on the same day (a range for any day clashes with every day). A preferred group must exist on a published offering of the same term; its course code and name are resolved and stored by the server, and names sent by the client are ignored.

**Not guaranteed.** Preferences are optional wishes that help the Advisor; they are never a booking. Saving them changes nothing else: not the schedule status, the processed schedule, any course offering, capacity or assigned count. Any future scheduling module must apply them only after mandatory courses, prerequisites, published offerings, capacity, timetable-clash rules, credit-hour limits and approved extra-hour rules are satisfied, in rank order where possible, and must never let a preference override one of those rules. A preferred group that is later unpublished, changed or full simply cannot be honoured. The page states this to the student above the form.

Seed demo data with `npm.cmd run seed:scheduling-preferences --workspace=server` after the account seed. It uses a term whose advising deadline has not passed, or adds a demo term after all existing terms when there is none, makes sure that term has one published course offering (creating one for a catalogue course without an offering in that term, never modifying existing offerings), and gives `advising.student@student.guc.edu.eg` a ranked sample set with one item of each type and a note. Existing preferences are preserved and the script refuses to run in production. Run `npm.cmd run test:scheduling-preferences --workspace=server`; the deadline and validation tests need no database, and the route tests need local MongoDB on port 27017 and use a uniquely named temporary database. They cover access for every role, own-data-only access, create and update, the unique student-and-term rule, version conflicts, the Cairo deadline boundary in summer and winter time, every validation and contradiction rule, preferred-group checks, the absence of side effects and private-field exclusion.

## Staff view of scheduling preferences (requirement 58)

An Advisor with active advising membership opens **Advising students → View details → View scheduling preferences**; **Back to advising details** returns to the same student and **Back to results** still restores the list. A Coordinator opens **Administration → Student directory → View** on an Advising Student and chooses **View scheduling preferences**. Normal Students and Administrators have no entry point. The panel opens on the term whose preferences were updated most recently, or the term open for advising when nothing was submitted, and a **Term** select shows which terms have a submission. It lists the preferences in priority order (1 is the highest) with their type, the student's note, the **Submitted** date and the **Last updated** time in Cairo time, and whether the student can still change them. A preferred group that was unpublished, moved to another term or removed since it was saved is marked **No longer available**. **Refresh** fetches the latest submission. There are no edit controls.

The routes are read-only and live under the existing mount: `GET /api/scheduling-preferences/students/:id/terms` returns the terms with a submission plus the current and upcoming terms, newest first, as `{ id, name, advisingDeadline, isOpen, hasPreferences, updatedAt }`, and `GET /api/scheduling-preferences/students/:id/terms/:termId` returns `{ student: { fullName, studentId, major }, term, isOpen, preferences }`. `preferences` is `null` when nothing was submitted (or the student cleared the set), otherwise `{ items, note, submittedAt, updatedAt }` with items in rank order and `currentlyAvailable` on preferred-group items. The edit `version`, offering IDs and every other user field are left out. Both require a Coordinator, or an Advisor who passes the shared membership check; as in requirement 53, access does not depend on assignment and inactive advising students remain viewable. A target that is not an Advising Student, an invalid ID or an unknown term returns 404; other roles receive 403, including an Advising Student asking for their own ID, and signed-out callers 401. Past terms stay readable. No staff write route exists: any other method or path under `/students` answers 404, and the student routes of requirement 57 keep refusing staff. Viewing writes nothing. Both sets of routes share one serializer, `server/src/services/schedulingPreferenceSerializer.js`.

**Satisfy when feasible; the rules always win.** The panel states this permanently: preferences are information for the person building the schedule. Mandatory courses, prerequisites, published offerings, capacity, timetable-clash rules, credit-hour limits and approved extra-hour rules always take priority, and nothing in this feature applies a preference automatically or changes scheduling validation. `currentlyAvailable` is a hint, not a capacity or clash check. A student who submitted no preferences is shown as such and can still receive a schedule; the empty state says so.

This checkout has no draft-schedule editor for advising students yet (Standard schedules cover normal students' group templates only). When one is added, it should show the panel next to the schedule being built with one line, `<StudentPreferencesPanel studentId={student.id} initialTermId={term.id} onSessionExpired={onSessionExpired} />` from `client/src/preferences/StudentPreferencesPanel.jsx`; omitting `onBack` hides the back button. The editor must keep enforcing every scheduling rule itself.

Run `npm.cmd run test:staff-scheduling-preferences --workspace=server` with local MongoDB on port 27017; it uses a uniquely named temporary database. It covers access for every role and target, rank order, note and timestamps, the hidden version, students without preferences, `currentlyAvailable`, the absence of write routes and side effects, updates becoming visible, and reading after the deadline. Run `test:scheduling-preferences` alongside it.

## Password reset

The login page's **Forgot password?** flow requests a six-digit code through `POST /api/auth/password-reset/request`, then confirms the code and new password through `POST /api/auth/password-reset/confirm`. Codes expire after 10 minutes, allow at most five verification attempts, and are stored as keyed digests. A successful reset stores a bcrypt hash as the user's new password hash. Reset requests and confirmations are rate limited.

During local development, `OTP_TEST_RECIPIENT` receives codes for seeded accounts with fake GUC inboxes. In production, that override is ignored and codes are sent to the account's registered GUC email. Use a real inbox only in your private `server/.env`; never commit SMTP credentials. The profile's **Change password** action reuses this same OTP flow.

## Available scripts

- `npm run dev` - run client and API together
- `npm run dev:client` - run only the React client
- `npm run dev:server` - run only the Express API
- `npm run build` - build the client for production
- `npm start` - start the API
