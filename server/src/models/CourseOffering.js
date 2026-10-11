import mongoose from 'mongoose';
import { STUDENT_MAJORS } from '../utils/majors.js';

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
    eligibleMajors: [{ type: String, enum: STUDENT_MAJORS }],
    eligibleSemesters: [{ type: Number }], 
    isPublished: { 
        type: Boolean, 
        default: false 
    },
    groups: [groupSchema] 
}, { timestamps: true });

export default mongoose.model('CourseOffering', courseOfferingSchema);