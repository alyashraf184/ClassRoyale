import AdvisorMembership from '../models/AdvisorMembership.js';
import User from '../models/User.js';

const EMAIL_PATTERN = /^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/;

export async function validateInstructorEmails(value) {
  const fieldErrors = {};
  if (!Array.isArray(value) || value.length === 0) {
    return { fieldErrors: { instructors: 'Enter at least one instructor email address.' }, instructors: [] };
  }

  const instructors = value.map((email) => typeof email === 'string' ? email.trim().toLowerCase() : '');
  const invalidFormat = instructors.filter((email) => !EMAIL_PATTERN.test(email) || !email.endsWith('@guc.edu.eg'));
  if (invalidFormat.length) {
    fieldErrors.instructors = `Enter valid GUC staff email addresses: ${[...new Set(invalidFormat)].join(', ')}.`;
    return { fieldErrors, instructors };
  }

  if (new Set(instructors).size !== instructors.length) {
    return { fieldErrors: { instructors: 'Each instructor email can only be listed once.' }, instructors };
  }

  const users = await User.find({
    email: { $in: instructors },
    isActive: true,
    role: { $in: ['teaching_assistant', 'advisor'] },
  }).select('email role').lean();
  const activeAdvisorIds = users.filter((user) => user.role === 'advisor').map((user) => user._id);
  const activeAdvisorMemberships = activeAdvisorIds.length
    ? await AdvisorMembership.find({ advisor: { $in: activeAdvisorIds }, status: 'active' }).select('advisor').lean()
    : [];
  const eligibleAdvisorIds = new Set(activeAdvisorMemberships.map((membership) => String(membership.advisor)));
  const eligibleEmails = new Set(users
    .filter((user) => user.role === 'teaching_assistant' || eligibleAdvisorIds.has(String(user._id)))
    .map((user) => user.email));
  const unknownEmails = instructors.filter((email) => !eligibleEmails.has(email));

  if (unknownEmails.length) {
    fieldErrors.instructors = `These emails are not active Teaching Assistant or Advisor accounts: ${[...new Set(unknownEmails)].join(', ')}.`;
  }

  return { fieldErrors, instructors };
}
