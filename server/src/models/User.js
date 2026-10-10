import mongoose from 'mongoose';
import { ADVISING_REASONS } from './advisingReasons.js';

export const USER_ROLES = [
  'normal_student',
  'advising_student',
  'advisor',
  'coordinator',
  'administrator',
];

const userSchema = new mongoose.Schema(
  {
    fullName: {
      type: String,
      required: true,
      trim: true,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    passwordHash: {
      type: String,
      required: true,
      select: false,
    },
    role: {
      type: String,
      required: true,
      enum: USER_ROLES,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    advisorAssignmentVersion: { type: Number, default: 0 },
    advisorAssignmentHistory: {
      type: [{
        previousAdvisor: {
          id: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
          fullName: String,
          email: String,
        },
        assignedAdvisor: {
          id: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
          fullName: String,
          email: String,
        },
        performedBy: {
          id: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
          fullName: String,
          email: String,
          role: String,
        },
        performedAt: { type: Date, required: true },
      }],
      default: [],
    },
    studentProfile: {
      studentId: { type: String, trim: true },
      studentType: { type: String, trim: true },
      major: { type: String, trim: true },
      currentSemester: { type: String, trim: true },
      academicStanding: { type: String, trim: true },
      advisingReasons: { type: [{ type: String, enum: Object.keys(ADVISING_REASONS) }], default: undefined },
      assignedAdvisor: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
      },
      scheduleStatus: { type: String, trim: true },
      processedSchedule: {
        processedAt: Date,
        templateId: { type: mongoose.Schema.Types.ObjectId, ref: 'StandardScheduleTemplate' },
        term: { type: mongoose.Schema.Types.ObjectId, ref: 'Term' },
        groupNumber: String,
        courses: [{ course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course' }, courseCode: String, courseName: String, creditHours: Number,
          lecture: { groupNumber: String, day: String, startTime: String, endTime: String, room: String },
          tutorial: { groupNumber: String, day: String, startTime: String, endTime: String, room: String },
          lab: { groupNumber: String, day: String, startTime: String, endTime: String, room: String } }],
      },
      blockingStep: { type: String, trim: true },

    standardScheduleGroup: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'StandardScheduleTemplate',
      default: null,
    },
    processedSchedule: {
      processedAt: { type: Date, default: null },
      templateId: { type: mongoose.Schema.Types.ObjectId, ref: 'StandardScheduleTemplate', default: null },
      term: { type: mongoose.Schema.Types.ObjectId, ref: 'Term', default: null },
      groupNumber: { type: String, default: null },
      courses: {
        type: [
          {
            course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course' },
            courseCode: String,
            courseName: String,
            creditHours: Number,
            lecture: {
              groupNumber: String,
              day: String,
              startTime: String,
              endTime: String,
              room: String,
            },
            tutorial: {
              groupNumber: String,
              day: String,
              startTime: String,
              endTime: String,
              room: String,
            },
            lab: {
              groupNumber: String,
              day: String,
              startTime: String,
              endTime: String,
              room: String,
            },
          },
        ],
        default: [],
      },
    },
    },
  },
  {
    timestamps: true,
    collection: 'users',
  },
);

const User = mongoose.model('User', userSchema);

export default User;
