import User from '../models/User.js';
import Term from '../models/Term.js';
import ScheduleDraft from '../models/ScheduleDraft.js';
import SchedulingPreference from '../models/SchedulingPreference.js';
import ExtraHoursRequest from '../models/ExtraHoursRequest.js';
import SlotChangeRequest from '../models/SlotChangeRequest.js';
import SwapRequest from '../models/SwapRequest.js';
import AdvisingRequest from '../models/AdvisingRequest.js';
import { findEnrolledTerm, findSchedulingTerm } from './enrolledTerm.js';
import { cairoDateOf } from './advisingDeadlineService.js';

const dateOnly = (value) => {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10);
};
const shiftDate = (date, days) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);

export function deadlineTiming(value, now = new Date(), complete = false) {
  const date = dateOnly(value);
  if (!date) return { date: null, daysRemaining: null, state: complete ? 'completed' : 'undated' };
  const daysRemaining = Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${cairoDateOf(now)}T00:00:00Z`)) / 86400000);
  return { date, daysRemaining, state: complete ? 'completed' : daysRemaining < 0 ? 'closed' : daysRemaining === 0 ? 'today' : daysRemaining <= 3 ? 'soon' : 'upcoming' };
}

// A pure projection: dates come only from stored university records. It never writes
// schedules, requests, payments or completion flags, and never exposes draft contents.
export function buildDeadlineRescue({ student, term, draft = null, preferences = null, pendingSlots = 0, pendingApprovals = 0, payments = [], swap = null, now = new Date() }) {
  const deadlines = [], tasks = [];
  const role = student.role;
  const processed = student.studentProfile?.processedSchedule;
  const processedHere = Boolean(term && processed?.processedAt && String(processed.term?._id ?? processed.term) === String(term._id)
    && (!draft || new Date(processed.processedAt) >= new Date(draft.updatedAt)));
  const add = (item, date, complete = false) => deadlines.push({ ...item, ...deadlineTiming(date, now, complete) });
  if (term && role === 'normal_student') {
    const swapDate = dateOnly(term.swapDeadline), start = dateOnly(term.termStart);
    const beforeStart = start ? shiftDate(start, -1) : null;
    const closes = swapDate && beforeStart ? (swapDate < beforeStart ? swapDate : beforeStart) : swapDate;
    add({ id: 'schedule-swap', title: 'Whole-schedule swaps', owner: 'student', optional: true,
      description: start ? 'Optional. Swaps close at the earlier of the swap deadline or the start of the term.' : 'Optional. Review eligible groups before the swap window closes.',
      blocker: !processedHere ? 'A processed standard schedule is required. Contact student services if yours is missing.'
        : swap?.status === 'Open' ? 'Your request is open. A matching student must accept before the window closes.' : 'Review available groups and requests if you want to change your timetable.',
      action: { label: 'View swap requests', destination: 'swap-requests' },
      configuredSwapDate: swapDate, termStartDate: start,
    }, closes);
    if (deadlines.at(-1).state === 'closed') {
      deadlines.at(-1).blocker = 'The swap window has closed. You can review your request history; contact student services if you need help with your schedule.';
      deadlines.at(-1).action = { label: 'View swap history', destination: 'swap-requests/mine' };
    }
  }
  if (term && role === 'advising_student') {
    const waitingPayment = payments.some((payment) => String(payment.term?._id ?? payment.term) === String(term._id)
      && ['Approved', 'Awaiting Payment Choice'].includes(payment.status));
    let owner = 'advisor', blocker = 'Your advisor needs to create and complete your schedule draft.', action = { label: 'View my profile', destination: 'profile' };
    if (draft) {
      blocker = 'Your advisor is preparing or updating the schedule. Incomplete drafts remain private.';
      if (pendingSlots) {
        blocker = `${pendingSlots} slot-change request${pendingSlots === 1 ? ' is' : 's are'} waiting for staff review.`;
        action = { label: 'View slot-change requests', destination: 'slot-changes' };
      } else if (waitingPayment) {
        owner = 'student'; blocker = 'An approved extra-hours request needs your payment or installment choice.';
        action = { label: 'Review extra-hours payments', destination: 'student-extra-hours' };
      } else if (pendingApprovals || payments.some((payment) => String(payment.term?._id ?? payment.term) === String(term._id) && payment.status === 'Pending')) {
        blocker = 'An advising request is waiting for a staff decision. Check with your advisor about progress.';
      } else if (draft.readyForStudentReviewAt && draft.readyForStudentReviewBy) {
        owner = 'student'; blocker = 'Your schedule is marked ready for review. Check it and raise any slot-change requests before the deadline.';
        action = { label: 'Review my schedule', destination: 'schedule' };
      }
    }
    if (processedHere) { owner = 'none'; blocker = 'Your schedule for this term has been processed.'; action = { label: 'View my schedule', destination: 'schedule' }; }
    add({ id: 'advising', title: 'Advising and schedule review', owner, blocker, action,
      description: 'Finish the advising steps available to you before the university advising deadline. Staff approval and processing may still be required.' }, term.advisingDeadline, processedHere);
    const submitted = Boolean(preferences?.items?.length || preferences?.note?.trim());
    add({ id: 'preferences', title: 'Scheduling preferences', owner: 'student', optional: true,
      description: 'Optional preferences help your advisor; they do not override academic rules or guarantee a particular timetable.',
      blocker: submitted ? 'Your preferences are saved. You may update them while advising is open.' : 'No preferences are saved for this term.',
      action: { label: 'View scheduling preferences', destination: 'scheduling-preferences' },
    }, term.advisingDeadline, submitted);
  }
  for (const payment of payments) {
    if (payment.status === 'Deferred') {
      add({ id: `installment-${payment._id}`, title: payment.installment?.label || 'Deferred extra-hours installment', owner: 'student',
        description: 'This date is the recorded installment due date. Contact student services to confirm payment arrangements.',
        blocker: payment.installment?.dueDate ? 'Check the installment details and university payment arrangements.' : 'No installment due date is recorded. Ask student services; no date has been assumed.',
        action: { label: 'View extra-hours payments', destination: 'student-extra-hours' },
      }, payment.installment?.dueDate);
    } else if (['Approved', 'Awaiting Payment Choice'].includes(payment.status)) {
      tasks.push({ id: `payment-choice-${payment._id}`, title: 'Choose how to settle approved extra hours', owner: 'student',
        description: 'A payment or installment choice is waiting for you. This request has no separate payment deadline recorded.',
        action: { label: 'Review extra-hours payments', destination: 'student-extra-hours' } });
    }
  }
  const rank = { today: 0, soon: 1, upcoming: 2, closed: 3, undated: 4, completed: 5 };
  deadlines.sort((a, b) => rank[a.state] - rank[b.state] || (a.date ?? '9999').localeCompare(b.date ?? '9999') || a.id.localeCompare(b.id));
  const milestones = term ? [ ['termStart', 'Term starts'], ['teachingStart', 'Teaching starts'], ['teachingEnd', 'Teaching ends'], ['termEnd', 'Term ends'] ]
    .map(([key, title]) => ({ id: key, title, date: dateOnly(term[key]) })).filter((item) => item.date).sort((a, b) => a.date.localeCompare(b.date)) : [];
  return { generatedAt: now.toISOString(), today: cairoDateOf(now), timeZone: 'Africa/Cairo',
    term: term ? { id: String(term._id), name: term.name } : null, deadlines, tasks, milestones,
    summary: { dueSoon: deadlines.filter((item) => ['today', 'soon'].includes(item.state)).length,
      closed: deadlines.filter((item) => item.state === 'closed').length, completed: deadlines.filter((item) => item.state === 'completed').length },
  };
}

export async function getDeadlineRescue(studentId, now = new Date()) {
  const student = await User.findOne({ _id: studentId, isActive: true, role: { $in: ['normal_student', 'advising_student'] } })
    .select('role studentProfile.processedSchedule.term studentProfile.processedSchedule.processedAt').lean();
  if (!student) return null;
  const draft = student.role === 'advising_student' ? await ScheduleDraft.findOne({ student: studentId, finalizedAt: null })
    .select('term updatedAt readyForStudentReviewAt readyForStudentReviewBy').sort({ updatedAt: -1, _id: -1 }).lean() : null;
  const enrolled = draft ? null : await findEnrolledTerm(studentId);
  const fallback = !draft && !enrolled ? await findSchedulingTerm(now) : null;
  const termId = draft?.term ?? enrolled?._id ?? fallback?._id;
  const term = termId ? await Term.findById(termId).lean() : null;
  const [preferences, pendingSlots, payments, swap, pendingApprovals] = await Promise.all([
    term && student.role === 'advising_student' ? SchedulingPreference.findOne({ student: studentId, term: term._id }).select('items.rank note').lean() : null,
    term && student.role === 'advising_student' ? SlotChangeRequest.countDocuments({ student: studentId, term: term._id, status: 'pending' }) : 0,
    student.role === 'advising_student' ? ExtraHoursRequest.find({ student: studentId, status: { $in: ['Pending', 'Approved', 'Awaiting Payment Choice', 'Deferred'] } })
      .select('term status installment.label installment.dueDate').sort({ createdAt: -1 }).lean() : [],
    term && student.role === 'normal_student' ? SwapRequest.findOne({ student: studentId, term: term._id, status: 'Open' }).select('status').lean() : null,
    student.role === 'advising_student' ? AdvisingRequest.countDocuments({ student: studentId, status: 'pending', type: { $ne: 'slot_change' } }) : 0,
  ]);
  return buildDeadlineRescue({ student, term, draft, preferences, pendingSlots, pendingApprovals, payments, swap, now });
}
