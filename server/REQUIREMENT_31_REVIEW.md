# Requirement 31: fixes and testing guide

All six findings from the 11 October 2026 review have been addressed. The spreadsheet requirement remains unchanged.

## What changed

- Offering groups and assigned slots now carry a list of weekly meetings. The calendar, course details, offering editor, standard-template preview, advising details and swap previews display every meeting. Each group must supply the exact number of meetings required by its offering.
- Advisors with active membership and Coordinators can mark an open complete draft Ready for Student Review and edit its group assignments from the weekly schedule page. Administrators retain read-only access.
- Readiness is checked against published offering counts, group meetings and locations, required courses, current mandatory candidates, blocking validation issues and clashes. An empty mandatory-course list no longer prevents an otherwise complete draft from being reviewed.
- Approval and validation are bound to the draft contents and offering definitions. Group edits clear both marks. Changes made outside the editor also fail the fingerprint check, so stale approval cannot reveal an altered draft.
- The directory loads all required validation fields and uses the same completeness/review checks as the viewer. Incomplete, blocked and stale-marked drafts appear as Draft to staff and stay hidden from students.
- Empty or invalid processed schedules are rejected by both viewing endpoints. Test Normal Student, Karim Mahmoud and Ziad Ashraf now have populated processed standard schedules and valid published templates.

## Database

74 offerings, 222 groups and 492 weekly meetings have been populated. All sessions fit Sunday–Thursday in the four daytime blocks 08:00–10:00, 10:15–12:15, 13:00–15:00 and 15:15–17:15. Every required session is present. Verification found no cohort, instructor or room overlaps and no mismatched assigned-seat counts.

The repeated workload required more demo teaching capacity, so nine additional teaching-assistant accounts were added and instructors were balanced by weekly teaching load. Existing accounts and passwords were preserved. Existing course selections and group identities were retained during the timetable migration, which saved a backup in the system temporary directory and applied the offering/schedule updates atomically.

Seven Advising Student scenarios were refreshed. Each complete fixture has:
- CSEN 701: three lecture meetings.
- DE 101: two tutorial meetings.
- CSEN 704: two lab meetings.

The calendar therefore shows seven weekly sessions and correctly labels days without meetings as days off.

## Logins and scenarios

All seven accounts below use the same password as the existing test Advising Student, advising.student@student.guc.edu.eg.

| Student ID | Email | Initial behavior |
| --- | --- | --- |
| 61-31001 | demo.req31.ready.coordinator@student.guc.edu.eg | Coordinator-marked complete draft is visible; directory says Ready for Student Review. |
| 61-31002 | demo.req31.ready.advisor@student.guc.edu.eg | Advisor-marked complete draft is visible, including when no mandatory courses are listed. |
| 61-31003 | demo.req31.incomplete@student.guc.edu.eg | Required CSEN 704 lab is missing; hidden from the student; staff see Draft with an issue. |
| 61-31004 | demo.req31.unmarked@student.guc.edu.eg | Complete draft without review mark; hidden until staff mark it ready. |
| 61-31005 | demo.req31.blocked@student.guc.edu.eg | Blocking validation issue; hidden and cannot be marked ready. |
| 61-31006 | demo.req31.processed@student.guc.edu.eg | Final processed schedule remains visible; its finalized draft is not shown. |
| 61-31007 | demo.req31.stale.review@student.guc.edu.eg | Stale approval is rejected; hidden until reviewed again. |

Normal-student examples:
- Laila Ibrahim, 70-5984, demo.normal.02@student.guc.edu.eg.
- Test Normal Student, 61-5456, normal.student@student.guc.edu.eg.
- Karim Mahmoud, 67-53698, demo.normal.01@student.guc.edu.eg.
- Ziad Ashraf, 58-4698, demo.normal.06@student.guc.edu.eg.

The normal students' existing credentials are unchanged. Karim and Ziad retain their semester 4 profiles and use their matching Spring 2026 templates. Test Normal Student uses the semester 5 Winter 2026 template.

## Manual steps

1. Restart the app if it is not running in watch mode, and refresh the browser to load the latest client.
2. Log in as test.advisor@guc.edu.eg. Open Advising students, search a new student ID, open View details and View weekly schedule. A Coordinator uses Administration → Student directory → Weekly schedule.
3. Open 61-31001 or 61-31002. Check all seven weekly sessions, locations, the day-off labels and the matching Ready for Student Review directory status. Log in as that student and open account menu → My schedule to confirm the same calendar.
4. Open 61-31004 as staff. Click Mark Ready for Student Review. The heading and directory become ready. Log in as demo.req31.unmarked@student.guc.edu.eg; My schedule is now visible.
5. Open 61-31003 as staff. Its review button is disabled. Click Edit draft assignments and select CSEN 704 Lab group 1, which is clash-free with the seeded selections. Save draft assignments, then Mark Ready for Student Review. The student's calendar now includes both required lab meetings.
6. To check stale approval, start with 61-31001 while it is ready. Edit draft assignments, set its lab to Not assigned, and save. The directory becomes Draft, staff can still inspect it, and the student cannot see it. Restore Lab group 1, save and mark ready again; student visibility returns.
7. Open 61-31005. Staff see the blocking issue and cannot mark it ready. The student sees no available schedule. This deliberate fixture represents an unresolved academic validation issue and the group editor cannot bypass it.
8. Open 61-31007. It initially stays hidden despite the old review mark. Staff can check the complete draft and mark it ready again.
9. Log in as demo.req31.processed@student.guc.edu.eg and confirm the final seven-session schedule. Test any normal-student example to confirm a populated processed standard schedule.
10. Log in as test.administrator@guc.edu.eg and open the same students under Student directory → Weekly schedule. Read access is available, but the mark-ready and editing controls are absent. Normal and Advising Students can only view their own schedules.

## Automated verification and resetting fixtures

The focused regression suite passed 23 tests. The advising-directory/advisor regression suite passed 40 tests. The client production build passed. Verification against the populated database passed 45 route checks and verified all 492 weekly meetings, exact meeting counts, no resource clashes, consistent seat counts, correct directory statuses and all three repaired normal schedules.

Run from the project root:

    node --test server/test/studentSchedule.test.js server/test/timetableDistribution.test.js server/test/courseOfferingGroupValidation.test.js server/test/swapDestinations.test.js server/test/workflowStatus.test.js
    npm.cmd run verify:requirement31 --workspace=server

To restore the seven scenarios after manual review/edit tests:

    npm.cmd run seed:requirement31 --workspace=server -- --reset

This reset changes only the named requirement 31 fixtures, preserves credentials and reconciles the final fixture's reserved seats. Without --reset, existing scenarios are preserved.

To regenerate complete balanced test timetables, preview first:

    npm.cmd run seed:timetables --workspace=server
    npm.cmd run seed:timetables --workspace=server -- --apply

Timetable regeneration refreshes copied meeting lists and clears draft approvals, which must then be reviewed again. These data scripts refuse production mode. The viewer and review checks address requirement 31; they do not replace unrelated scheduling, payment or processing workflows.
