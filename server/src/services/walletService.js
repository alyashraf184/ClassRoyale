import mongoose from 'mongoose';
import User from '../models/User.js';
import { ADVISING_REQUEST_TYPES } from '../models/AdvisingRequest.js';
import WalletTransaction, {
  MAX_WALLET_LABEL_LENGTH, WALLET_CURRENCY, WALLET_KIND_DIRECTION, WALLET_RELATED_TYPES,
} from '../models/WalletTransaction.js';
import { notifyWalletTransaction } from './studentNotificationService.js';

export const DEFAULT_WALLET_PAGE_SIZE = 20;
export const MAX_WALLET_PAGE_SIZE = 50;
// Every failed attempt means exactly one other post took the position first, so N attempts
// always complete N posts made to one wallet at the same moment.
export const MAX_POST_ATTEMPTS = 10;

// Thrown for a post that must not happen. `code` is INVALID_INPUT, UNKNOWN_STUDENT,
// INSUFFICIENT_BALANCE, SOURCE_CONFLICT or BUSY.
export class WalletError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'WalletError';
    this.code = code;
  }
}

const latestEntry = (studentId) => WalletTransaction.findOne({ student: studentId }).sort({ seq: -1 });

// The balance is the latest entry's resulting balance; an empty wallet holds 0.
export async function getWalletSummary(studentId) {
  const latest = await latestEntry(studentId).select('seq balanceAfterMinor occurredAt').lean();
  return {
    balanceMinor: latest?.balanceAfterMinor ?? 0,
    currency: WALLET_CURRENCY,
    // seq runs 1..N without gaps, so the latest seq is the number of entries.
    transactionCount: latest?.seq ?? 0,
    lastTransactionAt: latest?.occurredAt ?? null,
  };
}

// Newest first. `before` is the seq cursor returned as nextCursor by the previous page.
export async function listWalletTransactions(studentId, { before = null, limit = DEFAULT_WALLET_PAGE_SIZE } = {}) {
  const size = Math.min(Math.max(1, limit), MAX_WALLET_PAGE_SIZE);
  const query = { student: studentId };
  if (before !== null) query.seq = { $lt: before };
  const found = await WalletTransaction.find(query).sort({ seq: -1 }).limit(size + 1).lean();
  const transactions = found.slice(0, size);
  return { transactions, nextCursor: found.length > size ? transactions.at(-1).seq : null };
}

function readPost({ studentId, direction, kind, amountMinor, related, occurredAt }) {
  const invalid = (message) => { throw new WalletError('INVALID_INPUT', message); };
  if (!mongoose.isValidObjectId(studentId)) invalid('A valid student is required.');
  if (!Object.hasOwn(WALLET_KIND_DIRECTION, kind ?? '')) invalid('The kind must be refund or payment.');
  if (WALLET_KIND_DIRECTION[kind] !== direction) invalid('A refund must be a credit and a payment must be a debit.');
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) invalid('The amount must be a positive whole number of piastres.');
  if (!related || typeof related !== 'object') invalid('The related request or payment is required.');
  if (!WALLET_RELATED_TYPES.includes(related.type)) invalid('The related type must be request or payment.');
  if (typeof related.sourceModel !== 'string' || !related.sourceModel.trim() || related.sourceModel.trim().length > 60) invalid('related.sourceModel is required.');
  if (!mongoose.isValidObjectId(related.sourceId)) invalid('related.sourceId must be a valid id.');
  if (related.requestType != null && !Object.hasOwn(ADVISING_REQUEST_TYPES, related.requestType)) invalid('related.requestType is not a known request type.');
  const label = typeof related.label === 'string' ? related.label.trim() : '';
  if (!label || label.length > MAX_WALLET_LABEL_LENGTH) invalid(`related.label is required (at most ${MAX_WALLET_LABEL_LENGTH} characters).`);
  const reference = related.reference == null ? null : String(related.reference).trim();
  if (reference !== null && (!reference || reference.length > 40)) invalid('related.reference can be at most 40 characters.');
  const when = occurredAt == null ? new Date() : new Date(occurredAt);
  if (Number.isNaN(when.getTime())) invalid('occurredAt must be a valid date.');
  return {
    student: new mongoose.Types.ObjectId(String(studentId)), direction, kind, amountMinor, occurredAt: when,
    related: {
      type: related.type, sourceModel: related.sourceModel.trim(), sourceId: new mongoose.Types.ObjectId(String(related.sourceId)),
      requestType: related.requestType ?? null, label, reference,
    },
  };
}

// INTERNAL: the only way a wallet entry is written. No route calls it; the seed and every
// future payment or refund module MUST post through it, naming their own document in
// related.sourceModel / related.sourceId.
//
// It works without multi-document transactions. Each post is one insert placed directly
// after the entry its balance was computed from: the unique { student, seq } index rejects
// a concurrent post that took the same position, and the post is then recomputed from the
// new latest entry. The unique source index makes it idempotent: posting the same refund
// or payment again returns the existing entry ({ created: false }) and changes nothing.
// A debit larger than the current balance is refused, so a balance never goes negative.
export async function postWalletTransaction(input, session = null) {
  const post = readPost(input ?? {});
  if (!await User.exists({ _id: post.student, role: 'advising_student' }).session(session)) {
    throw new WalletError('UNKNOWN_STUDENT', 'Wallet entries can only be posted for an advising student.');
  }
  const source = { 'related.sourceModel': post.related.sourceModel, 'related.sourceId': post.related.sourceId, kind: post.kind };

  for (let attempt = 1; attempt <= MAX_POST_ATTEMPTS; attempt += 1) {
    const existing = await WalletTransaction.findOne(source).session(session).lean();
    if (existing) {
      if (String(existing.student) !== String(post.student)) {
        throw new WalletError('SOURCE_CONFLICT', 'This refund or payment was already posted to another wallet.');
      }
      return { transaction: existing, created: false };
    }

    const latest = await latestEntry(post.student).select('seq balanceAfterMinor').session(session).lean();
    const balance = latest?.balanceAfterMinor ?? 0;
    const balanceAfterMinor = post.direction === 'credit' ? balance + post.amountMinor : balance - post.amountMinor;
    if (balanceAfterMinor < 0) throw new WalletError('INSUFFICIENT_BALANCE', 'The wallet balance is too low for this payment.');
    if (!Number.isSafeInteger(balanceAfterMinor)) throw new WalletError('INVALID_INPUT', 'The resulting balance is too large.');

    try {
      const [created] = await WalletTransaction.create([{ ...post, seq: (latest?.seq ?? 0) + 1, balanceAfterMinor, currency: WALLET_CURRENCY }], { session });
      // A caller that owns a transaction sends the notification after it commits.
      if (!session) await notifyWalletTransaction(post.student, created);
      return { transaction: created.toObject(), created: true };
    } catch (error) {
      // Another post took this seq, or the same source was posted meanwhile: look again.
      if (session || error.code !== 11000) throw error;
    }
  }
  throw new WalletError('BUSY', 'The wallet is busy. Try posting again.');
}
