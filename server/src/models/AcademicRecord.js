import mongoose from 'mongoose';

export const ACADEMIC_RECORD_STATUSES = ['completed', 'current'];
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
  grade: {
    type: Number,
    min: GRADE_MIN,
    max: GRADE_MAX,
    required: [function gradeRequired() { return this.status === 'completed'; }, 'A completed course needs a grade.'],
    validate: {
      validator(value) { return value == null || this.status === 'completed'; },
      message: 'A current course cannot have a grade yet.',
    },
  },
}, { timestamps: true, collection: 'academic_records' });
schema.index({ student: 1, status: 1 });
export default mongoose.model('AcademicRecord', schema);
