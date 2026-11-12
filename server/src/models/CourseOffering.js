import mongoose from 'mongoose';
import { STUDENT_MAJORS } from '../utils/majors.js';
import Course from './Course.js';
import { validateOfferingSlots } from '../validation/courseOfferingValidation.js';
import { meetingSchema } from './Meeting.js';

const groupSchema = new mongoose.Schema({
    meetings: { type: [meetingSchema], default: undefined },
    type: { 
        type: String, 
        enum: ['Lecture', 'Tutorial', 'Lab'], 
        required: true 
    },
    groupNumber: { type: String, required: true, trim: true, maxlength: 30 },
    day: { type: String, required: true, enum: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] },
    startTime: { type: String, required: true },
    endTime: { type: String, required: true },
    room: { type: String, required: true, trim: true, maxlength: 100 },
    maxCapacity: { type: Number, required: true, min: 1, validate: Number.isInteger },
    assignedCount: { type: Number, default: 0, min: 0, validate: Number.isInteger },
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
    lectureSlots: { type: Number, required: true, min: 0, validate: Number.isInteger, default: 0 },
    tutorialSlots: { type: Number, required: true, min: 0, validate: Number.isInteger, default: 0 },
    labSlots: { type: Number, required: true, min: 0, validate: Number.isInteger, default: 0 },
    instructors: [{ type: String }], 
    eligibleMajors: [{ type: String, enum: STUDENT_MAJORS }],
    eligibleSemesters: [{ type: Number }], 
    isPublished: { 
        type: Boolean, 
        default: false
    },
    conflictFlags: [{
        type: { type: String, enum: ['room', 'instructor'], required: true },
        groupNumber: { type: String, required: true },
        day: { type: String, required: true },
        message: { type: String, required: true },
    }],
    groups: [groupSchema] 
}, { timestamps: true });

courseOfferingSchema.pre('validate', async function validateWeeklySlots() {
    const course = this.populated('course')
        ? this.course
        : await Course.findById(this.course).select('creditHours');
    if (!course) {
        this.invalidate('course', 'The selected course does not exist.');
        return;
    }

    const { fieldErrors } = validateOfferingSlots(this, course.creditHours);
    for (const [field, message] of Object.entries(fieldErrors)) {
        this.invalidate(field === 'slots' ? 'lectureSlots' : field, message);
    }
});

export default mongoose.model('CourseOffering', courseOfferingSchema);
