Requirement 31 — weekly schedule viewing

Students use GET /api/student-schedule/me/current. Staff use GET
/api/student-schedule/students/:id/current. Both endpoints are read-only.
The existing /me/processed-schedule endpoint remains available unchanged.

Normal students see only their own processed schedule. Advising students see
a completed review-ready draft or their processed schedule. Active Advisors
can view advising students; Coordinators and Administrators can view students.
Staff access does not expose any schedule mutation operation.

No draft preparation/review workflow existed when this viewer was implemented.
ScheduleDraft is the read contract for those separate workflows:
- student and term identify the schedule; updatedAt orders drafts.
- courses use the same slot snapshots as processedSchedule.
- requiredCourses lists every mandatory course; requiredSlotTypes on each
  course lists its required components (conservatively defaults to all three).
- validatedAt certifies external scheduling validation; validationIssues with
  blocking=true hide a draft from the student. The viewer also checks course
  coverage, required slot fields, valid times and timetable clashes.
- readyForStudentReviewAt and readyForStudentReviewBy record the review mark;
  the reviewer must be an Advisor or Coordinator. Incomplete drafts stay hidden.
- finalizedAt removes the draft from current-draft viewing. Final schedules
  continue to use studentProfile.processedSchedule.

Draft writers must clear validation and review marks whenever assignments or
requirements change, validate against the current required courses/offerings,
and set the reviewer from the authenticated staff identity, never student input.
This requirement adds no writer, publication, processing or finalization workflow.

Run viewer tests with: node --test server/test/studentSchedule.test.js
