import mongoose from 'mongoose';
const schema = new mongoose.Schema({
  term: { type: mongoose.Schema.Types.ObjectId, ref: 'Term', required: true },
  major: String, semester: Number, studyGroup: { type: String, required: true },
  isPublished: { type: Boolean, default: false },
  courses: [{ courseOffering: { type: mongoose.Schema.Types.ObjectId, ref: 'CourseOffering' }, lectureGroup: String, tutorialGroup: String, labGroup: String }],
}, { timestamps: true, collection: 'standard_schedule_templates' });
export default mongoose.model('StandardScheduleTemplate', schema);
