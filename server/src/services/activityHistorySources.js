// Requirement 125 (Person 7): the ONLY place that names the schedule activity history's
// storage. The model lives on the unmerged branch person-4-requirements
// (server/src/models/ScheduleActivityHistory.js); see docs/p7/ACTIVITY_HISTORY_CONTRACT.md.
// P7 reads the collection with the raw driver, registers no model and never writes.

export const ACTIVITY_HISTORY_SOURCE = {
  // Mongoose default collection name for model 'ScheduleActivityHistory'.
  collection: 'scheduleactivityhistories',
  fields: {
    student: 'student',
    studentId: 'studentId',
    action: 'action',
    scheduleVersion: 'scheduleVersion',
    staff: 'staff',
    staffName: 'staffName',
    staffEmail: 'staffEmail',
    staffRole: 'staffRole',
    reason: 'reason',
    createdAt: 'createdAt',
  },
};
