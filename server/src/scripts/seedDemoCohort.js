import '../config/loadEnvironment.js';
import mongoose from 'mongoose';
import AcademicRecord from '../models/AcademicRecord.js';
import AdvisorMembership from '../models/AdvisorMembership.js';
import Course from '../models/Course.js';
import Term from '../models/Term.js';
import User from '../models/User.js';

const demoCourses = [
  { code: 'DEMO 101', name: 'Introduction to Computer Science', creditHours: 6, recommendedSemester: 1 },
  { code: 'DEMO 102', name: 'Mathematics I', creditHours: 6, recommendedSemester: 1 },
  { code: 'DEMO 201', name: 'Data Structures and Algorithms', creditHours: 6, recommendedSemester: 3 },
];
const recordTerms = ['Winter 2024', 'Spring 2024', 'Winter 2025'];
const advisorNames = ['Ahmed Hassan', 'Mariam El-Sayed', 'Omar Khalil', 'Salma Naguib'];
const administratorNames = ['Youssef Mansour', 'Nour Abdelrahman'];
const normalStudentNames = [
  'Karim Mahmoud',
  'Laila Ibrahim',
  'Amr Fathy',
  'Farah Samir',
  'Hana Mostafa',
  'Ziad Ashraf',
];
const advisingStudentNames = [
  'Omar Hossam',
  'Mariam Tarek',
  'Youssef Adel',
  'Nour Mohamed',
  'Salma Emad',
];

function createAccounts() {
  const advisors = advisorNames.map((fullName, index) => ({
    fullName,
    email: `demo.advisor.${String(index + 1).padStart(2, '0')}@guc.edu.eg`,
    role: 'advisor',
    isActive: true,
  }));
  const administrators = administratorNames.map((fullName, index) => ({
    fullName,
    email: `demo.admin.${String(index + 1).padStart(2, '0')}@guc.edu.eg`,
    role: 'administrator',
    isActive: true,
  }));
  const students = [
    ...normalStudentNames.map((fullName, index) => ({
      type: 'normal',
      number: index + 1,
      fullName,
    })),
    ...advisingStudentNames.map((fullName, index) => ({
      type: 'advising',
      number: index + 1,
      fullName,
    })),
  ];

  return { advisors, administrators, students };
}

async function ensureDemoCourses() {
  for (const course of demoCourses) {
    await Course.updateOne(
      { code: course.code },
      {
        $setOnInsert: {
          ...course,
          type: 'core',
          faculty: 'MET',
          offeringSeasons: ['Winter', 'Spring'],
          prerequisites: [],
        },
      },
      { upsert: true, runValidators: true },
    );
  }

  const courses = await Course.find()
    .select('_id code name creditHours')
    .sort({ recommendedSemester: 1, code: 1 })
    .limit(3)
    .lean();

  if (courses.length < 3) {
    throw new Error('Unable to prepare three courses for demo academic history.');
  }

  return courses;
}

async function seedDemoCohort() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Demo accounts cannot be seeded in production.');
  }
  if (!process.env.MONGODB_URI) {
    throw new Error('MONGODB_URI is required.');
  }
  await mongoose.connect(process.env.MONGODB_URI);

  try {
    const { advisors, administrators, students } = createAccounts();
    const studentEmails = students.map(({ type, number }) => (
      `demo.${type}.${String(number).padStart(2, '0')}@student.guc.edu.eg`
    ));
    const accountEmails = [
      ...advisors.map(({ email }) => email),
      ...administrators.map(({ email }) => email),
      ...studentEmails,
    ];
    const existingAccounts = await User.find({ email: { $in: accountEmails } })
      .select('email role')
      .lean();
    const expectedRoles = new Map([
      ...advisors.map(({ email, role }) => [email, role]),
      ...administrators.map(({ email, role }) => [email, role]),
      ...students.map(({ type, number }) => [
        `demo.${type}.${String(number).padStart(2, '0')}@student.guc.edu.eg`,
        `${type}_student`,
      ]),
    ]);

    for (const account of existingAccounts) {
      if (expectedRoles.get(account.email) !== account.role) {
        throw new Error(`A demo account email is already used by a different role: ${account.email}`);
      }
    }

    const standardTestAccount = await User.findOne({
      email: 'normal.student@student.guc.edu.eg',
      role: 'normal_student',
      isActive: true,
    }).select('+passwordHash');
    if (!standardTestAccount) {
      throw new Error('Seed the standard test accounts first so demo accounts can share their password.');
    }

    const passwordHash = standardTestAccount.passwordHash;
    const insertedAccounts = new Map();
    for (const account of advisors) {
      insertedAccounts.set(account.email, await User.findOneAndUpdate(
        { email: account.email },
        { $set: { ...account, passwordHash } },
        { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true },
      ));
    }
    for (const account of administrators) {
      insertedAccounts.set(account.email, await User.findOneAndUpdate(
        { email: account.email },
        { $set: { ...account, passwordHash } },
        { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true },
      ));
    }

    const coordinator = await User.findOne({ role: 'coordinator', isActive: true })
      .select('_id');
    let rosterCount = 0;
    if (coordinator) {
      for (const advisor of advisors) {
        const advisorUser = insertedAccounts.get(advisor.email);
        const result = await AdvisorMembership.updateOne(
          { advisor: advisorUser._id },
          {
            $setOnInsert: {
              advisor: advisorUser._id,
              status: 'active',
              history: [{
                action: 'added',
                performedBy: coordinator._id,
                performedAt: new Date(),
                email: {
                  recipient: advisor.email,
                  fullName: advisor.fullName,
                  status: 'not_requested',
                  attempts: 0,
                },
              }],
            },
          },
          { upsert: true, runValidators: true },
        );
        rosterCount += result.upsertedCount;
      }
    }

    const advisorUsers = advisors.map(({ email }) => insertedAccounts.get(email));
    const studentAccounts = [];
    for (const student of students) {
      const { type, number } = student;
      const paddedNumber = String(number).padStart(2, '0');
      const email = `demo.${type}.${paddedNumber}@student.guc.edu.eg`;
      const role = `${type}_student`;
      const semester = 4 + ((number - 1) % 5);
      const cohortPrefix = String(1 + 3 * (semester - 1)).padStart(2, '0');
      const studentNumber = type === 'normal' ? number : 1000 + number;
      const studentId = `${cohortPrefix}-${String(studentNumber).padStart(4, '0')}`;
      const studentProfile = {
        studentId,
        studentType: type === 'normal' ? 'Normal Student' : 'Advising Student',
        major: 'MET',
        currentSemester: `Semester ${semester}`,
        academicStanding: 'Good standing',
        ...(type === 'advising' ? { scheduleStatus: 'Not Started' } : {}),
        ...(type === 'advising' && advisorUsers.length
          ? { assignedAdvisor: advisorUsers[(number - 1) % advisorUsers.length]._id }
          : {}),
      };
      const user = await User.findOneAndUpdate(
        { email },
        {
          $set: {
            fullName: student.fullName,
            email,
            role,
            isActive: true,
            passwordHash,
            studentProfile,
          },
        },
        { upsert: true, new: true, runValidators: true },
      );
      if (type === 'normal') {
        await User.updateOne(
          { _id: user._id },
          { $unset: { 'studentProfile.assignedAdvisor': '' } },
        );
      }
      studentAccounts.push({ user, studentId });
    }

    const courses = await ensureDemoCourses();
    let academicRecordCount = 0;
    for (const [studentIndex, { user }] of studentAccounts.entries()) {
      for (const [courseIndex, course] of courses.entries()) {
        const termName = recordTerms[courseIndex];
        const identity = {
          student: user._id,
          course: course._id,
          termName,
          status: 'completed',
          examPeriod: 'regular',
        };
        if (await AcademicRecord.exists(identity)) continue;

        const term = await Term.findOne({ name: termName }).select('_id');
        await AcademicRecord.create({
          ...identity,
          courseCode: course.code,
          courseName: course.name,
          creditHours: course.creditHours,
          term: term?._id ?? null,
          grade: 1.3 + ((studentIndex + courseIndex) % 10) * 0.3,
        });
        academicRecordCount += 1;
      }
    }

    console.log(`Demo cohort is ready: ${advisors.length} advisors, ${administrators.length} administrators, ${students.filter(({ type }) => type === 'normal').length} normal students, and ${students.filter(({ type }) => type === 'advising').length} advising students.`);
    console.log(`Added ${academicRecordCount} academic records and ${rosterCount} advisor roster memberships.`);
    if (!coordinator) {
      console.log('No active Coordinator account was found; advisors were created but not added to the advisor roster.');
    }
    for (const email of accountEmails) {
      console.log(email);
    }
  } finally {
    await mongoose.disconnect();
  }
}

seedDemoCohort().catch((error) => {
  console.error('Unable to seed demo cohort:', error.message);
  process.exitCode = 1;
});
