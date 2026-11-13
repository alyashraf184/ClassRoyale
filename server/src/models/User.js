import mongoose from 'mongoose';
import { ADVISING_REASONS } from './advisingReasons.js';
import { isValidStudentId } from '../utils/studentId.js';
import { isWorkflowStatusAllowed, STUDENT_WORKFLOW_STATUSES } from '../utils/workflowStatus.js';
import { STUDENT_MAJORS } from '../utils/majors.js';
import { meetingSchema } from './Meeting.js';

const bachelorProjectSchema = new mongoose.Schema({
  season: { type: String, enum: ['Winter', 'Spring'], required: true },
  selectedAt: { type: Date, required: true },
}, { _id: false });

export const USER_ROLES = [
  'normal_student',
  'advising_student',
  'teaching_assistant',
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
      studentId: {
        type: String,
        trim: true,
        unique: true,
        sparse: true,
        validate: {
          validator: (studentId) => studentId == null || isValidStudentId(studentId),
          message: 'Student ID must use a valid cohort prefix and contain 4 or 5 digits.',
        },
      },
      studentType: { type: String, trim: true },
      major: { type: String, trim: true, enum: STUDENT_MAJORS },
      currentSemester: { type: String, trim: true },
      academicStanding: { type: String, trim: true },
      advisingReasons: { type: [{ type: String, enum: Object.keys(ADVISING_REASONS) }], default: undefined },
      assignedAdvisor: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
      },
      scheduleStatus: {
        type: String,
        trim: true,
        enum: STUDENT_WORKFLOW_STATUSES,
      },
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
      bachelorProject: { type: bachelorProjectSchema, default: null },
      courses: {
        type: [
          {
            course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course' },
            courseCode: String,
            courseName: String,
            creditHours: Number,
            lecture: {
              meetings: { type: [meetingSchema], default: undefined },
              groupNumber: String,
              day: String,
              startTime: String,
              endTime: String,
              room: String,
            },
            tutorial: {
              meetings: { type: [meetingSchema], default: undefined },
              groupNumber: String,
              day: String,
              startTime: String,
              endTime: String,
              room: String,
            },
            lab: {
              meetings: { type: [meetingSchema], default: undefined },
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

userSchema.pre('validate', function removeAdvisorFromNormalStudent() {
  if (this.role === 'normal_student' && this.studentProfile?.assignedAdvisor) {
    this.set('studentProfile.assignedAdvisor', undefined);
  }
  const scheduleStatus = this.studentProfile?.scheduleStatus;
  if (scheduleStatus && !isWorkflowStatusAllowed(this.role, scheduleStatus)) {
    this.invalidate(
      'studentProfile.scheduleStatus',
      `Workflow status "${scheduleStatus}" is not valid for role "${this.role}".`,
    );
  }
});

userSchema.pre(['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'findOneAndReplace'], async function validateWorkflowStatusQuery() {
  const update = this.getUpdate() ?? {};
  const sets = update.$set ?? update;
  const profile = sets.studentProfile;
  const insert = update.$setOnInsert ?? {};
  const insertProfile = insert.studentProfile;
  const status = sets['studentProfile.scheduleStatus']
    ?? profile?.scheduleStatus
    ?? insert['studentProfile.scheduleStatus']
    ?? insertProfile?.scheduleStatus;
  if (status == null) return;

  const role = sets.role ?? insert.role ?? this.getQuery().role;
  let roles;
  if (typeof role === 'string') {
    roles = [role];
  } else if (this.op !== 'updateMany' && (this.getQuery()._id || this.getQuery().email)) {
    const student = await this.model.findOne(this.getQuery()).select('role').lean();
    roles = student ? [student.role] : [];
  } else {
    roles = await this.model.distinct('role', this.getQuery());
  }

  if (!roles.length || roles.some((studentRole) => !isWorkflowStatusAllowed(studentRole, status))) {
    throw new Error(`Workflow status "${status}" is not valid for the matched student role.`);
  }
});

const User = mongoose.model('User', userSchema);

export default User;
