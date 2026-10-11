export const STUDENT_ID_PREFIXES = Array.from(
  { length: 24 },
  (_, index) => String(1 + 3 * index).padStart(2, '0'),
);

const studentIdPattern = new RegExp(
  `^(?:${STUDENT_ID_PREFIXES.join('|')})-\\d{4,5}$`,
);

export function isValidStudentId(studentId) {
  return typeof studentId === 'string' && studentIdPattern.test(studentId);
}
