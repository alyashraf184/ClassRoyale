import mongoose from 'mongoose';
import User from '../models/User.js';
import Course from '../models/Course.js';
import { buildAdvisingStudentOverview } from './advisingStudentOverview.js';
import ScheduleDraft from '../models/ScheduleDraft.js';
import AcademicRecord from '../models/AcademicRecord.js';
import ExtraHoursRequest from '../models/ExtraHoursRequest.js';

const REPEAT_COST_PER_CREDIT_MINOR = 100000; // EGP 1,000 per credit
const NEW_COST_PER_CREDIT_MINOR = 80000;     // EGP 800 per credit
const STANDARD_MAX_CREDITS = 34;
const MAX_ADDITIONAL_CREDITS = 3;

export async function createExtraHoursRequest(advisorId, studentId, termId, requestedCourses) {
  if (!mongoose.Types.ObjectId.isValid(studentId)) throw new Error('Invalid student ID provided.');
  if (!mongoose.Types.ObjectId.isValid(termId)) throw new Error('Invalid term ID provided.');

  const student = await User.findOne({ _id: studentId, role: 'advising_student', isActive: true });
  if (!student) throw new Error('Advising student not found or is inactive.');

  const overview = await buildAdvisingStudentOverview(studentId);
  if (overview?.creditHourAllowance.isProbation === true || student.studentProfile?.academicStanding === 'Probation') {
    throw new Error('Probation students cannot receive extra hours.');
  }

  const draft = await ScheduleDraft.findOne({ student: studentId, term: termId, finalizedAt: null });
  if (!draft) throw new Error('No open draft schedule found for this student.');

  const ids = new Set(requestedCourses.map((item) => String(item.courseId)));
  if (ids.size !== requestedCourses.length) throw new Error('Select each course once.');
  
  const currentCredits = draft.courses.filter((item) => !ids.has(String(item.course)))
    .reduce((sum, item) => sum + item.creditHours, 0);
  
  let newCredits = 0;
  let totalCostMinor = 0;
  const coursesToAdd = [];

  for (const reqCourse of requestedCourses) {
    const course = await Course.findById(reqCourse.courseId);
    if (!course) throw new Error(`Course ${reqCourse.courseId} not found.`);

    const hasTakenBefore = await AcademicRecord.exists({ student: studentId, course: course._id });
    const isRepeat = !!hasTakenBefore;

    // Per-credit calculation
    const costPerCredit = isRepeat ? REPEAT_COST_PER_CREDIT_MINOR : NEW_COST_PER_CREDIT_MINOR;
    const costMinor = costPerCredit * course.creditHours;
    
    coursesToAdd.push({
      course: course._id, courseCode: course.code, courseName: course.name,
      creditHours: course.creditHours, isRepeat, costMinor
    });

    newCredits += course.creditHours;
    totalCostMinor += costMinor;
  }

  // 34 + 3 = 37 max credits
  if (currentCredits + newCredits > STANDARD_MAX_CREDITS + MAX_ADDITIONAL_CREDITS) {
     throw new Error(`Cannot exceed the maximum allowed credits (37). Current: ${currentCredits}, Requested: ${newCredits}.`);
  }

  return await ExtraHoursRequest.create({
    student: studentId, advisor: advisorId, term: termId,
    courses: coursesToAdd, totalCreditHours: newCredits, totalCostMinor, status: 'Pending'
  });
}