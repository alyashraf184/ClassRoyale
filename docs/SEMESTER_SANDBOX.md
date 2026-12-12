# Semester Sandbox — feature 6

Open **Semester Sandbox** from Overview or the workspace menu. Normal and advising
students experiment with their own records. Advisors with active membership can select
only their assigned active advising students. Coordinators can select all active advising
students, including unassigned students. Administrators and teaching assistants have no
Sandbox entry or API access.

Plan A and Plan B begin as independent copies of the selected term's visible schedule,
or empty plans if there is none. Students never receive private, incomplete or stale-review
drafts. Staff may start from an authorized student's draft. Normal-student processed
schedules require a published source template. Only explicitly selected schedule fields
are returned, with no grades, GPA, instructor emails or private workflow details.

Try courses, remove them, change lecture/tutorial/lab groups, switch between plans, copy
one plan onto the other, reset to baseline or clear a plan. The active plan's timetable and
comparison update immediately. Compare against the starting schedule or the other plan.
Every recurring meeting is retained. The diagnostics identify missing groups, clashes,
changed/unavailable assignments, invalid meetings, full/unknown-capacity groups and
excess course credits. Full groups remain selectable for what-if experiments, with a
warning; no seat is reserved. An unchanged group already in the baseline is distinguished
from trying to join a full group. All capacities are snapshots, not live guarantees.

Metrics show course credits, days with assigned sessions and gaps between those sessions.
Missing assignments can understate days/gaps. Unknown values remain unknown. Project
credits are excluded. A copied bachelor project remains visible for comparison, with an
explicit note that project eligibility and companion-course rules are not assessed.

Current/future terms are selected using Cairo dates, including daylight saving. Published
offerings must match the student's current major and semester, the course's offering
season, and passed prerequisites; previously passed courses are excluded. This follows
the existing eligible-course approach, including its passed-attempt rule. Future semester
progression, future grades, mandatory-course completeness and final registration eligibility
are not predicted. A term with no matching published offerings shows an empty state.
No fictitious meetings are generated.

Advising-student allowance comes from the existing credit-hour service using current
records. Only Paid/Deferred extra-hour approvals for selected courses in that term count,
capped to each course's credits. Unsettled approvals do not increase it. Normal-student
allowance is shown as unknown because that service is specific to advising students.
The current allowance may differ in a future term. A clean simulation is never approval.

Plans live only in component memory: no local/session storage, cookies, new model,
database migration, environment setting or Sandbox write endpoint. Leaving the page,
reloading it, changing student/term or **Reload source data (discard plans)** discards both
experiments. The ordinary authenticated session remains managed by the existing app.
The only API routes are GET `/api/semester-sandbox/students` (staff) and GET
`/api/semester-sandbox/context` (session-owned student, or authorized staff studentId).
Responses use `Cache-Control: no-store`. There is no apply-to-real-schedule button.

## Verification

Run:

```text
node --test server/test/semesterSandboxSimulation.test.js server/test/semesterSandbox.test.js server/test/scheduleComparison.test.js server/test/deadlineRescue.test.js server/test/advisorPriority.test.js
npm run build
```

API tests use isolated temporary databases, not application records. They check role and
membership restrictions, assignment isolation, query validation, no private-data leakage,
unchanged scheduling collections across reads, private/ready/stale draft visibility,
published normal-student sources, no offerings/terms and Cairo's term-end boundary.
Pure tests cover independent plans, duplicate prevention, recurring meetings, adjacency,
clashes, capacity, credits, missing data, project-only plans and comparison regression.

Manual checks: Ahmed (Normal), Mohamed (Advising), Karim (Advisor), Nadia (Coordinator).
Try a different group in A, confirm B stays unchanged, create a clash/full-group warning,
clear/copy/reset, search with no match, compare against B, switch term/student, reload
source data and leave/return. Check the 390px phone layout. Do not submit real requests
or alter real drafts while testing the Sandbox.
