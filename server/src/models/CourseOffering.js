import mongoose from 'mongoose';
<<<<<<< HEAD
const schema = new mongoose.Schema({
  course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true },
  term: { type: mongoose.Schema.Types.ObjectId, ref: 'Term', required: true },
  isPublished: { type: Boolean, default: false },
  groups: [{ type: { type: String, enum: ['Lecture', 'Tutorial', 'Lab'] }, groupNumber: String, day: String, startTime: String, endTime: String, room: String, maxCapacity: Number, assignedCount: Number }],
}, { timestamps: true });
export default mongoose.model('CourseOffering', schema);
=======

const groupSchema = new mongoose.Schema({
    type: { 
        type: String, 
        enum: ['Lecture', 'Tutorial', 'Lab'], 
        required: true 
    },
    groupNumber: { type: String, required: true },
    day: { type: String, required: true },
    startTime: { type: String, required: true },
    endTime: { type: String, required: true },
    room: { type: String, required: true },
    maxCapacity: { type: Number, required: true },
    assignedCount: { type: Number, default: 0 },
});

const courseOfferingSchema = new mongoose.Schema({
    course: { 
        type: mongoose.Schema.Types.ObjectId, 
        ref: 'Course', 
        required: true 
    },
    term: { 
        type: mongoose.Schema.Types.ObjectId, 
        ref: 'Term', 
        required: true 
    },
    instructors: [{ type: String }], 
    eligibleMajors: [{ type: String }], 
    eligibleSemesters: [{ type: Number }], 
    isPublished: { 
        type: Boolean, 
        default: false 
    },
    groups: [groupSchema] 
}, { timestamps: true });

export default mongoose.model('CourseOffering', courseOfferingSchema);
>>>>>>> origin/main
