import mongoose from 'mongoose';

// Requirement 61 added 'unattended': the student was registered for the course in a past
// term but did not attend it. It has no grade and must say which term it was.
export const ACADEMIC_RECORD_STATUSES = ['completed', 'current', 'unattended'];
const TERM_NAME_PATTERN = /^\s*(winter|spring|summer)\s+\d{4}\s*$/i;
// GUC grade scale: 0.7 is the best grade and 5.0 the worst.
export const GRADE_MIN = 0.7;
export const GRADE_MAX = 5.0;
// Requirement 55: which exam of the term produced the result. A makeup record keeps the
// term (season) whose makeup it is; documents written before this field read as 'regular'.
export const EXAM_PERIODS = ['regular', 'first_makeup', 'second_makeup'];

// One attempt of one course by one student. Transcript producers write here; the
// academic-history page only reads. A failed attempt stays 'completed' with its grade,
// and a retake is a new record, so a student may have several records for one course.
const schema = new mongoose.Schema({
  student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true },
  // Snapshots keep the transcript stable when the catalogue or term is edited later.
  courseCode: { type: String, required: true, uppercase: true, trim: true },
  courseName: { type: String, required: true, trim: true },
  creditHours: { type: Number, required: true, min: 0.5, max: 12 },
  term: { type: mongoose.Schema.Types.ObjectId, ref: 'Term', default: null },
  termName: { type: String, trim: true, default: null },
  status: { type: String, enum: ACADEMIC_RECORD_STATUSES, required: true },
  examPeriod: { type: String, enum: EXAM_PERIODS, default: 'regular' },
  // Requirement 59 "transfer from another major/university": a course passed before joining
  // this programme. It counts toward completed hours, prerequisites and bachelor eligibility,
  // but has no GUC term, so it is left out of the GPA and of every transcript.
  transferCredit: { type: Boolean, default: false },
  grade: {
    type: Number,
    min: GRADE_MIN,
    max: GRADE_MAX,
    required: [function gradeRequired() { return this.status === 'completed'; }, 'A completed course needs a grade.'],
    validate: {
      validator(value) { return value == null || this.status === 'completed'; },
      message: 'Only a completed course can have a grade.',
    },
  },
}, { timestamps: true, collection: 'academic_records' });
schema.index({ student: 1, status: 1 });
// An unattended course is placed in time by its term: a Term reference or a "Season Year" name.
schema.pre('validate', function requireTermWhenUnattended() {
  if (this.status === 'unattended' && !this.term && !TERM_NAME_PATTERN.test(this.termName ?? '')) {
    this.invalidate('termName', 'An unattended course needs its term, as a term reference or a name such as "Winter 2025".');
  }
});
schema.pre('validate', function checkTransferCredit() {
  if (!this.transferCredit) return;
  if (this.status !== 'completed' || this.grade == null || this.grade > 4.0) {
    this.invalidate('transferCredit', 'A transfer credit must be a completed, passed course.');
  }
  if (this.term || this.termName) this.invalidate('termName', 'A transfer credit has no GUC term.');
});
export default mongoose.model('AcademicRecord', schema);
