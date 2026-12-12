# Advisor Priority Box — feature 4

Advisors and Coordinators can open **Advisor Priority Box** from Overview or the
workspace menu. Advisors need active advising membership and see only their assigned
active Advising Students. Coordinators see all active Advising Students, including
unassigned students. This does not change the broader existing directory permissions.

The default view contains work the viewer can advance. **Include waiting cases** adds
student review/payment steps and Coordinator-only decisions to an Advisor's view.
Waiting cases have no decision button for that viewer and sort after actionable cases.

Within each group, order is: passed deadline, today, within three days, within seven
days, upcoming, then undated. Cases in the same band use the earlier deadline, then
the longest time open, then a stable case ID. Cairo dates include the final deadline
date and daylight saving. Waiting age uses request creation/submission or draft creation,
not ordinary edit timestamps. Missing dates/ages remain explicitly unknown.

Sources are pending slot changes, extra hours, mandatory-course removals, exit exams,
submitted graduation plans, and unfinished schedule workflows. Completed workflows,
resolved requests, inactive students, Normal Students and private graduation-plan drafts
are excluded. Each submitted request is its own case; an additional generic workflow
case is suppressed when a pending source request already represents that student.

Slot/extra-hour requests use their actual term's advising deadline. Removal, exit-exam
and graduation-plan records have no separate term deadline field; their cards explicitly
label the related draft/current scheduling term's advising deadline as context, not a
newly imposed due date. No exam or payment due dates are invented. A passed deadline
prompts follow-up, never overrides existing endpoint validation.

Draft creation, schedule and student-specific slot requests open inside the new page,
with **Back to Priority Box** and filters preserved. Other Coordinator decisions link
to the existing decision queues (not directly to a single request); use the student name
or ID shown on the priority card to locate it there. Advisor assignment links to the
existing Student directory. All writes remain in existing, authorized workflows.

The queue itself is read-only, refreshes every minute/on focus, and offers search,
priority filters and 12-case pages. It does not modify priorities, write a second workflow
status, send messages or make decisions. Ranking does not use grades, GPA or academic
standing. No database migration or new configuration is required.

## Verification

Run `node --test server/test/advisorPriority.test.js` and `npm run build`.
Tests use isolated temporary databases and cover ordering, role/membership checks,
assignment scope, missing dates, read-only behavior and private-data exclusion.

For manual testing, use Karim (Advisor) and Nadia (Coordinator). Check different scopes,
waiting-case toggle, search/no-match/clear, deadline filters, paging, action destinations,
Back to Priority Box and Back to overview. Check phone layout and reload of
`#/advisor-priority`. Existing Winter 2026 dates may be passed; follow-up labels are
expected. Viewing the queue does not extend those dates or approve anything.
