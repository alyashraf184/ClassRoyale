import { randomUUID } from 'node:crypto';
import User from '../models/User.js';
import Term from '../models/Term.js';
import SwapRequest from '../models/SwapRequest.js';
import StandardScheduleTemplate from '../models/StandardScheduleTemplate.js';
import SwapMatchSubscription from '../models/SwapMatchSubscription.js';
import SwapMatchDelivery from '../models/SwapMatchDelivery.js';
import { swapBlockReason, isProcessed, swapWindowOpen, termHasStarted } from './swapService.js';
import { createMailTransport } from './mailTransport.js';

export function swapMatchEmail({ email, group, deliveryId, clientOrigin = process.env.CLIENT_ORIGIN }) {
  const url = new URL('/#/swap-requests/eligible', clientOrigin || 'http://localhost:5173');
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Invalid client origin.');
  return {
    from: process.env.MAIL_FROM, to: email,
    messageId: `<swap-match-${deliveryId}@classroyale.local>`,
    subject: `ClassRoyale: a swap into Group ${group} is available`,
    text: `A student in Group ${group} has an open request to swap into your current group. Your registered subjects, term and cohort match.\n\nReview the timetable and complete the swap here:\n${url.href}\n\nAvailability can change: this email does not reserve a swap. The system checks eligibility again before completion. If you have your own open request, withdraw it before accepting another.\n\nYou received this email because you enabled Swap Match Alerts. Turn them off on the Swap requests page.\n\nClassRoyale — GUC Scheduling`,
  };
}

async function sendMatchEmail(input) {
  const result = await createMailTransport().sendMail(swapMatchEmail(input));
  if (result.rejected?.length || (Array.isArray(result.accepted) && !result.accepted.length)) {
    throw new Error('Mail delivery rejected.');
  }
}

// Share the existing swap rule functions, without calling the page's expiration routine.
async function eligibleMatches(student, now) {
  const viewer = student.studentProfile?.processedSchedule;
  if (!isProcessed(viewer)) return [];
  const term = await Term.findById(viewer.term).lean();
  if (!term || !swapWindowOpen(term, now) || termHasStarted(term, now)) return [];
  const requests = await SwapRequest.find({ status: 'Open', term: viewer.term,
    student: { $ne: student._id }, 'desiredGroups.template': viewer.templateId }).sort({ createdAt: 1 }).lean();
  const owners = await User.find({ _id: { $in: requests.map((request) => request.student) },
    role: 'normal_student', isActive: true }).select('studentProfile.processedSchedule').lean();
  const schedules = new Map(owners.map((owner) => [String(owner._id), owner.studentProfile?.processedSchedule]));
  const templates = await StandardScheduleTemplate.find({ _id: { $in: [viewer.templateId, ...requests.map((request) => request.currentTemplate)] } })
    .select('major semester').lean();
  const cohorts = new Map(templates.map((template) => [String(template._id), `${template.major}|${template.semester}`]));
  const cohort = cohorts.get(String(viewer.templateId));
  return requests.filter((request) => cohort && cohorts.get(String(request.currentTemplate)) === cohort
    && !swapBlockReason(request, viewer, schedules.get(String(request.student))))
    .map((request) => ({ id: request._id, currentGroup: request.currentGroup }));
}

// Reuse the eligibility used by the existing open-request page. No schedule or
// request is changed here. A unique delivery key + lease coordinates multiple workers.
export async function scanSwapMatchAlerts({ now: fixedNow, sendEmail = sendMatchEmail } = {}) {
  const clock = () => fixedNow ?? new Date();
  await Promise.all([SwapMatchDelivery.init(), SwapMatchSubscription.init()]);
  let checked = 0, sent = 0, failed = 0;
  const subscriptions = SwapMatchSubscription.find({ enabled: true }).lean().cursor();
  for await (const subscription of subscriptions) {
    const now = clock();
    try {
      const student = await User.findOne({ _id: subscription.student, role: 'normal_student', isActive: true })
        .select('email studentProfile.processedSchedule').lean();
      if (!student?.studentProfile?.processedSchedule?.templateId) continue;
      checked += 1;
      await SwapMatchSubscription.updateOne({ _id: subscription._id }, { $set: { lastCheckedAt: now } });
      const term = await Term.findById(student.studentProfile.processedSchedule.term).lean();
      if (!term || !swapWindowOpen(term, now) || termHasStarted(term, now)) continue;
      const matches = await eligibleMatches(student, now);
      for (const match of matches) {
        const key = { student: student._id, request: match.id, template: student.studentProfile.processedSchedule.templateId };
        try {
          await SwapMatchDelivery.updateOne(key, { $setOnInsert: key }, { upsert: true });
        } catch (error) { if (error.code !== 11000) throw error; }
        const claim = randomUUID();
        const delivery = await SwapMatchDelivery.findOneAndUpdate({ ...key, sentAt: null,
          nextAttemptAt: { $lte: now }, $or: [{ lockedUntil: null }, { lockedUntil: { $lte: now } }],
        }, { $set: { claim, lockedUntil: new Date(now.getTime() + 120_000) }, $inc: { attempts: 1 } }, { new: true }).lean();
        if (!delivery) continue;
        try {
          // Opt-out, deactivation, a changed schedule or a completed request can race a scan.
          const stillSubscribed = await SwapMatchSubscription.exists({ _id: subscription._id, enabled: true });
          const stillActive = await User.findOne({ _id: student._id, isActive: true, role: 'normal_student',
            'studentProfile.processedSchedule.templateId': key.template }).select('studentProfile.processedSchedule').lean();
          const stillEligible = stillSubscribed && stillActive
            && (await eligibleMatches(stillActive, clock())).some((request) => String(request.id) === String(match.id));
          if (!stillEligible) {
            await SwapMatchDelivery.updateOne({ _id: delivery._id, claim }, { $set: { lockedUntil: null } });
            continue;
          }
          await sendEmail({ email: student.email, group: match.currentGroup, deliveryId: delivery._id });
          await SwapMatchDelivery.updateOne({ _id: delivery._id, claim }, { $set: { sentAt: new Date(), lockedUntil: null } });
          await SwapMatchSubscription.updateOne({ _id: subscription._id }, { $set: { lastSentAt: new Date(), deliveryFailed: false } });
          sent += 1;
        } catch {
          failed += 1;
          await SwapMatchDelivery.updateOne({ _id: delivery._id, claim }, { $set: {
            lockedUntil: null, nextAttemptAt: new Date(now.getTime() + Math.min(60, 2 ** Math.min(delivery.attempts, 6)) * 60_000),
          } });
          await SwapMatchSubscription.updateOne({ _id: subscription._id }, { $set: { deliveryFailed: true } });
        }
      }
    } catch (error) {
      failed += 1;
      console.error('Swap match scan could not check a subscription:', error.name);
    }
  }
  return { checked, sent, failed };
}

export function startSwapMatchAlertWorker({ intervalMs = 60_000, scan = scanSwapMatchAlerts } = {}) {
  let running = false, stopped = false;
  async function tick() {
    if (running || stopped) return;
    running = true;
    try { await scan(); }
    catch (error) { console.error('Swap match scan failed:', error.name); }
    finally { running = false; }
  }
  const timer = setInterval(() => void tick(), intervalMs);
  timer.unref();
  void tick();
  return () => { stopped = true; clearInterval(timer); };
}
