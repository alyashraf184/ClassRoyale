import mongoose from 'mongoose';
const schema = new mongoose.Schema({
  course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true },
  term: { type: mongoose.Schema.Types.ObjectId, ref: 'Term', required: true },
  isPublished: { type: Boolean, default: false },
  groups: [{ type: { type: String, enum: ['Lecture', 'Tutorial', 'Lab'] }, groupNumber: String, day: String, startTime: String, endTime: String, room: String, maxCapacity: Number, assignedCount: Number }],
}, { timestamps: true });
export default mongoose.model('CourseOffering', schema);
