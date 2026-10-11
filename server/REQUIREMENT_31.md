Requirement 31 — weekly schedule viewing

Students use GET /api/student-schedule/me/current. Staff use GET
/api/student-schedule/students/:id/current. Both endpoints are read-only.
The existing /me/processed-schedule endpoint also checks processed schedule validity.

Normal students see only their own processed schedule. Advising students see
a completed review-ready draft or their processed schedule. Active Advisors
can view advising students; Coordinators and Administrators can view students.
Administrators have read-only access. Active Advisors and Coordinators may use
POST /students/:id/review-ready and PUT /students/:id/draft-groups beneath
/api/student-schedule. Both actions require the current draft revision; the
weekly schedule page provides these controls.

ScheduleDraft is the contract for draft viewing and staff review:
- student and term identify the schedule; updatedAt orders drafts.
- courses use the same slot snapshots as processedSchedule. Each slot contains
  all weekly meetings, with day, start/end times and room for every meeting.
- requiredCourses lists every mandatory course; requiredSlotTypes on each
  course provides component metadata. Published offerings determine required
  components, meeting counts and selected group definitions authoritatively.
- validatedAt and validatedFingerprint record validation; validationIssues with
  blocking=true hide a draft from the student. The viewer also checks course
  coverage, current mandatory candidates, exact offering meetings, valid times
  and timetable clashes. An empty mandatory-course list is permitted.
- readyForStudentReviewAt and readyForStudentReviewBy record the review mark;
  the reviewer must be an Advisor or Coordinator. reviewFingerprint binds the
  approval to assignments and source offerings. Incomplete or stale drafts stay hidden.
- finalizedAt removes the draft from current-draft viewing. Final schedules
  continue to use studentProfile.processedSchedule.

Draft writers must clear validation and review marks whenever assignments or
requirements change, validate against the current required courses/offerings,
and set the reviewer from the authenticated staff identity, never student input.
The group editor preserves the course list and clears validation/review marks
when saving. Mark-ready validates the current draft and records the authenticated
reviewer. Publication, processing and finalization use their separate workflows.

See REQUIREMENT_31_REVIEW.md for the populated scenarios and manual test steps.

Run viewer tests with: node --test server/test/studentSchedule.test.js
