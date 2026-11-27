import AcademicStanding from '../models/AcademicStanding.js';
import Term from '../models/Term.js';
import User from '../models/User.js';
import { createMailTransport } from './mailTransport.js';

const PROBATION = 'Probation';

export function hasTwoConsecutiveProbationSemesters(standings) {
  const current = standings[0]?.term;
  const previous = standings[1]?.term;
  const currentStart = current?.termStart instanceof Date ? current.termStart.getTime() : null;
  const previousStart = previous?.termStart instanceof Date ? previous.termStart.getTime() : null;
  return standings.length >= 2
    && standings[0].standing === PROBATION
    && standings[1].standing === PROBATION
    && current?.termEnd instanceof Date
    && previous?.termEnd instanceof Date
    && currentStart !== null
    && previousStart !== null
    && currentStart > previousStart;
}

export function warningDateForTerm(term) {
  if (!(term?.termEnd instanceof Date)) return null;
  const warningDate = new Date(term.termEnd);
  warningDate.setUTCDate(warningDate.getUTCDate() + 1);
  return warningDate;
}

function termHasEnded(term, now) {
  const warningDate = warningDateForTerm(term);
  if (!warningDate) return false;
  return warningDate <= now;
}

export function probationWarningEmail(student, secondTerm) {
  return {
    from: process.env.MAIL_FROM,
    to: student.email,
    messageId: `<probation-warning-${student._id}-${secondTerm._id}@classroyale.local>`,
    subject: 'Academic standing warning',
    text: `Hello ${student.fullName},\n\nYou have remained on probation for two consecutive semesters, including ${secondTerm.term.name}. If you do not leave probation in the following semester, you may be exposed to termination from the university.\n\nPlease contact your academic advisor if you need support.\n\nGUC Advising — ClassRoyale`,
  };
}

export async function sendProbationWarning(student, secondTerm, transport = createMailTransport()) {
  const result = await transport.sendMail(probationWarningEmail(student, secondTerm));
  if (result.rejected?.length || (Array.isArray(result.accepted) && !result.accepted.length)) {
    throw new Error('The mail server rejected the recipient.');
  }
}

export async function evaluateProbationWarning(studentId, sendEmail = sendProbationWarning, now = new Date()) {
  const student = await User.findOne({ _id: studentId, role: 'advising_student', isActive: true })
    .select('_id fullName email')
    .lean();
  if (!student) throw new Error('Active advising student not found.');

  const standings = await AcademicStanding.find({ student: student._id })
    .populate('term', 'name season year termStart termEnd')
    .lean();
  standings.sort((left, right) => (
    new Date(right.term?.termStart ?? right.createdAt).getTime()
    - new Date(left.term?.termStart ?? left.createdAt).getTime()
  ) || new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime());
  if (!hasTwoConsecutiveProbationSemesters(standings)
    || !termHasEnded(standings[0]?.term, now)
    || !termHasEnded(standings[1]?.term, now)) {
    return { sent: false, reason: 'terms-not-completed' };
  }

  // Requirement 118: one warning per unbroken run of probation semesters, sent after its second
  // semester. A third (or later) probation semester in the same run does not warn again.
  for (let index = 1; index < standings.length && standings[index].standing === PROBATION; index += 1) {
    if (standings[index].probationWarning?.status === 'sent') return { sent: false, reason: 'already-warned' };
  }

  const secondTerm = standings[0];
  if (!secondTerm.probationWarning) {
    await AcademicStanding.updateOne(
      { _id: secondTerm._id, probationWarning: null },
      { $set: { probationWarning: { status: 'pending' } } },
    );
  }

  const claimed = await AcademicStanding.findOneAndUpdate(
    {
      _id: secondTerm._id,
      'probationWarning.status': { $in: ['pending', 'failed'] },
      $or: [
        { 'probationWarning.lockedUntil': null },
        { 'probationWarning.lockedUntil': { $lte: now } },
      ],
    },
    {
      $set: {
        'probationWarning.status': 'sending',
        'probationWarning.lockedUntil': new Date(now.getTime() + 60000),
        'probationWarning.lastError': null,
      },
      $inc: { 'probationWarning.attempts': 1 },
    },
    { new: true },
  ).populate('term', 'name');
  if (!claimed) return { sent: false, reason: 'already-sent-or-in-progress' };

  try {
    await sendEmail(student, claimed.toObject ? claimed.toObject() : claimed);
    await AcademicStanding.updateOne(
      { _id: claimed._id, 'probationWarning.status': 'sending' },
      { $set: { 'probationWarning.status': 'sent', 'probationWarning.sentAt': new Date() }, $unset: { 'probationWarning.lockedUntil': '' } },
    );
    return { sent: true, standingId: claimed._id };
  } catch (error) {
    await AcademicStanding.updateOne(
      { _id: claimed._id, 'probationWarning.status': 'sending' },
      { $set: { 'probationWarning.status': 'failed', 'probationWarning.lastError': error.message }, $unset: { 'probationWarning.lockedUntil': '' } },
    );
    throw error;
  }
}

export async function scanProbationWarnings({ now = new Date(), sendEmail = sendProbationWarning, onError = console.error } = {}) {
  const [students, completedTerm] = await Promise.all([
    User.find({ role: 'advising_student', isActive: true })
      .select('_id fullName email studentProfile.academicStanding')
      .lean(),
    Term.findOne({ termStart: { $lte: now }, termEnd: { $lte: now } })
      .sort({ termEnd: -1, _id: -1 })
      .lean(),
  ]);
  let sent = 0;
  for (const student of students) {
    try {
      if (completedTerm && student.studentProfile?.academicStanding) {
        await AcademicStanding.updateOne(
          { student: student._id, term: completedTerm._id },
          {
            $setOnInsert: {
              standing: student.studentProfile.academicStanding,
              probationWarning: null,
            },
          },
          { upsert: true, runValidators: true },
        );
      }
      const result = await evaluateProbationWarning(student._id, sendEmail, now);
      if (result.sent) sent += 1;
    } catch (error) {
      onError(`Probation warning scan failed for ${student._id}: ${error.message}`);
    }
  }
  return { scanned: students.length, sent };
}

export async function recordAcademicStanding({ studentId, termId, standing, sendEmail }) {
  const [student, term] = await Promise.all([
    User.findOne({ _id: studentId, role: 'advising_student', isActive: true }).select('_id'),
    Term.findById(termId).select('_id'),
  ]);
  if (!student) throw new Error('Active advising student not found.');
  if (!term) throw new Error('Academic term not found.');
  const record = await AcademicStanding.findOneAndUpdate(
    { student: student._id, term: term._id },
    { $set: { standing: String(standing).trim() } },
    { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true },
  );
  await User.updateOne({ _id: student._id }, { $set: { 'studentProfile.academicStanding': record.standing } });
  const warning = await evaluateProbationWarning(student._id, sendEmail);
  return { record, warning };
}
