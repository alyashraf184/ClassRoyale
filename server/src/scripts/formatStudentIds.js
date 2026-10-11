import '../config/loadEnvironment.js';
import mongoose from 'mongoose';
import User from '../models/User.js';
import { isValidStudentId, STUDENT_ID_PREFIXES } from '../utils/studentId.js';

function getCohortKey(profile) {
  return JSON.stringify([
    profile.major?.trim().toLocaleLowerCase() || 'unspecified',
    profile.currentSemester?.trim().toLocaleLowerCase() || 'unspecified',
  ]);
}

function getIdPrefix(studentId) {
  return studentId.slice(0, studentId.indexOf('-'));
}

async function formatStudentIds() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Demo student IDs cannot be formatted in production.');
  }
  if (!process.env.MONGODB_URI) {
    throw new Error('MONGODB_URI is required.');
  }

  await mongoose.connect(process.env.MONGODB_URI);

  try {
    const students = await User.find({
      role: { $in: ['normal_student', 'advising_student'] },
    })
      .select('studentProfile.studentId studentProfile.major studentProfile.currentSemester')
      .lean();
    const groups = new Map();
    const validIdCounts = new Map();
    const usedIds = new Set();
    const reservedPrefixes = new Set();

    for (const student of students) {
      const profile = student.studentProfile ?? {};
      const key = getCohortKey(profile);
      if (!groups.has(key)) {
        groups.set(key, { key, profile, students: [], prefixes: new Map() });
      }
      groups.get(key).students.push(student);

      const studentId = profile.studentId;
      if (isValidStudentId(studentId)) {
        validIdCounts.set(studentId, (validIdCounts.get(studentId) ?? 0) + 1);
        usedIds.add(studentId);
        const prefix = getIdPrefix(studentId);
        reservedPrefixes.add(prefix);
        const prefixCounts = groups.get(key).prefixes;
        prefixCounts.set(prefix, (prefixCounts.get(prefix) ?? 0) + 1);
      }
    }

    const duplicatedValidIds = [...validIdCounts.values()].filter((count) => count > 1).length;
    if (duplicatedValidIds) {
      throw new Error(`Found ${duplicatedValidIds} duplicated valid student ID(s); resolve them before formatting IDs.`);
    }

    const sortedGroups = [...groups.values()].sort((left, right) => (
      getCohortKey(left.profile).localeCompare(getCohortKey(right.profile))
    ));
    const updates = [];

    for (const group of sortedGroups) {
      const existingPrefixes = [...group.prefixes.entries()]
        .sort((left, right) => right[1] - left[1] || Number(left[0]) - Number(right[0]));
      let prefix = existingPrefixes[0]?.[0];

      if (!prefix && group.students.some(({ studentProfile }) => (
        !isValidStudentId(studentProfile?.studentId)
      ))) {
        prefix = STUDENT_ID_PREFIXES.find((candidate) => !reservedPrefixes.has(candidate));
        if (!prefix) {
          throw new Error(`More than ${STUDENT_ID_PREFIXES.length} cohorts need new prefixes; no IDs were changed.`);
        }
        reservedPrefixes.add(prefix);
      }

      if (!prefix) continue;

      for (const student of group.students) {
        if (isValidStudentId(student.studentProfile?.studentId)) continue;

        let sequence = 1;
        let studentId;
        do {
          if (sequence > 99999) {
            throw new Error('A cohort exceeds the available 5-digit student ID range; no IDs were changed.');
          }
          studentId = `${prefix}-${String(sequence).padStart(4, '0')}`;
          sequence += 1;
        } while (usedIds.has(studentId));

        usedIds.add(studentId);
        updates.push({ userId: student._id, studentId });
      }
    }

    for (const update of updates) {
      await User.updateOne(
        { _id: update.userId },
        { $set: { 'studentProfile.studentId': update.studentId } },
        { runValidators: true },
      );
    }

    console.log(`Formatted ${updates.length} student ID(s) across ${groups.size} major-and-semester cohort(s).`);
    console.log(`${students.length - updates.length} existing student ID(s) already followed the required format and were preserved.`);
  } finally {
    await mongoose.disconnect();
  }
}

formatStudentIds().catch((error) => {
  console.error('Unable to format student IDs:', error.message);
  process.exitCode = 1;
});
