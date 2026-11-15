import mongoose from 'mongoose';
import User from '../models/User.js';
import { WALLET_CURRENCY } from '../models/WalletTransaction.js';
import { FinancialRecordError } from './financialRecordQuery.js';
import {
  FINANCIAL_RECORD_DETAIL_FIELDS, FINANCIAL_RECORD_REQUEST_SOURCE, FINANCIAL_RECORD_SOURCES, normaliseSourceStage, SETTLEMENT_OPTIONS,
} from './financialRecordSources.js';
import { formatCsvDateTime, toCsv } from '../utils/csvExport.js';

// Requirement 98 (Person 7): one read-only list of extra-hours financial records, built from
// Person 6's payment and deferred-charge collections. Nothing is copied into a P7
// collection: a single aggregation merges the sources ($unionWith), applies the query from
// buildFinancialRecordQuery, sorts and pages, and joins only the page's students ($lookup),
// so there is one database round trip and no N+1. A search on the GUC student ID (req 99)
// needs the student before filtering, so then the join moves ahead of $match instead.
const studentJoinStage = () => ({
  $lookup: {
    from: User.collection.collectionName,
    let: { studentRef: '$studentRef' },
    pipeline: [
      { $match: { $expr: { $eq: ['$_id', '$$studentRef'] } } },
      { $project: { _id: 1, fullName: 1, 'studentProfile.studentId': 1 } },
    ],
    as: 'studentUser',
  },
});

export function buildFinancialRecordPipeline({ filter, joinStudentsBeforeFilter = false, sort, skip, limit }) {
  const [first, ...rest] = FINANCIAL_RECORD_SOURCES;
  return {
    collection: first.collection,
    pipeline: [
      normaliseSourceStage(first),
      ...rest.map((source) => ({
        $unionWith: { coll: source.collection, pipeline: [normaliseSourceStage(source)] },
      })),
      ...(joinStudentsBeforeFilter ? [studentJoinStage()] : []),
      { $match: filter },
      { $sort: sort },
      {
        $facet: {
          records: [
            { $skip: skip },
            { $limit: limit },
            ...(joinStudentsBeforeFilter ? [] : [studentJoinStage()]),
          ],
          total: [{ $count: 'count' }],
        },
      },
    ],
  };
}

const idOrNull = (value) => (value == null ? null : String(value));

export function toFinancialRecordDto(record) {
  const student = record.studentUser?.[0] ?? null;
  return {
    recordId: String(record._id),
    student: {
      id: idOrNull(record.studentRef),
      studentId: student?.studentProfile?.studentId ?? null,
      name: student?.fullName ?? null,
    },
    request: { id: idOrNull(record.requestId) },
    amount: {
      minor: Number.isSafeInteger(record.amountMinor) ? record.amountMinor : null,
      currency: WALLET_CURRENCY,
    },
    settlementOption: record.settlementOption,
    reference: { type: record.reference?.type ?? null, value: record.reference?.value ?? null },
    relevantDate: record.relevantDate ?? null,
    // Passed through exactly as Person 6 stores it.
    status: record.status ?? null,
  };
}

// Requirement 101: one record with its request and source details, in one aggregation.
// The record ID is looked up by _id in every source (each lookup uses the _id index); the
// raw source document is carried along only to read the detail fields named in
// financialRecordSources.js and is never returned as-is.
export function buildFinancialRecordDetailPipeline(recordId) {
  const sourceStages = (source) => {
    const { $project } = normaliseSourceStage(source);
    return [{ $match: { _id: recordId } }, { $project: { ...$project, raw: '$$ROOT' } }];
  };
  const requestFields = Object.values(FINANCIAL_RECORD_REQUEST_SOURCE.fields);
  const [first, ...rest] = FINANCIAL_RECORD_SOURCES;
  return {
    collection: first.collection,
    pipeline: [
      ...sourceStages(first),
      ...rest.map((source) => ({ $unionWith: { coll: source.collection, pipeline: sourceStages(source) } })),
      { $limit: 1 },
      studentJoinStage(),
      {
        $lookup: {
          from: FINANCIAL_RECORD_REQUEST_SOURCE.collection,
          let: { requestId: '$requestId' },
          pipeline: [
            { $match: { $expr: { $eq: ['$_id', '$$requestId'] } } },
            { $project: Object.fromEntries(['_id', 'createdAt', 'updatedAt', ...requestFields].map((name) => [name, 1])) },
          ],
          as: 'requestDocument',
        },
      },
    ],
  };
}

const valueOrNull = (value) => (value === undefined ? null : value);

export function toFinancialRecordDetailsDto(record) {
  const dto = toFinancialRecordDto(record);
  const fields = FINANCIAL_RECORD_REQUEST_SOURCE.fields;
  const request = record.requestDocument?.[0] ?? null;
  const raw = record.raw ?? {};
  const hours = request?.[fields.hoursRequested];
  const extraFields = FINANCIAL_RECORD_DETAIL_FIELDS[record.sourceKey] ?? {};
  return {
    ...dto,
    request: {
      id: dto.request.id,
      // False when the charge names a request that cannot be found.
      found: Boolean(request),
      hoursRequested: Number.isFinite(hours) ? hours : null,
      status: valueOrNull(request?.[fields.status]),
      submittedAt: valueOrNull(request?.[fields.submittedAt] ?? request?.createdAt),
      decidedAt: valueOrNull(request?.[fields.decidedAt]),
      createdAt: valueOrNull(request?.createdAt),
      updatedAt: valueOrNull(request?.updatedAt),
    },
    settlement: {
      kind: record.sourceKey,
      reference: dto.reference,
      amount: dto.amount,
      date: dto.relevantDate,
      status: dto.status,
      ...Object.fromEntries(Object.entries(extraFields).map(([name, path]) => [name, raw[path] == null ? null : String(raw[path])])),
      createdAt: valueOrNull(raw.createdAt),
      updatedAt: valueOrNull(raw.updatedAt),
    },
    // Requirement 102 fills this with refunds and cancellations.
    reversalHistory: [],
  };
}

export async function getFinancialRecord(recordId) {
  const { collection, pipeline } = buildFinancialRecordDetailPipeline(recordId);
  const [record] = await mongoose.connection.db.collection(collection).aggregate(pipeline).toArray();
  if (!record) throw new FinancialRecordError('NOT_FOUND', 'Financial record not found.');
  return toFinancialRecordDetailsDto(record);
}

// Requirement 127: the most rows one export may contain.
export const MAX_FINANCIAL_RECORD_EXPORT_ROWS = 10_000;

export class FinancialRecordExportTooLargeError extends Error {
  constructor(total) {
    super(`${total.toLocaleString('en-US')} records match this search, but an export can contain at most ${MAX_FINANCIAL_RECORD_EXPORT_ROWS.toLocaleString('en-US')}. Narrow the search and try again.`);
    this.name = 'FinancialRecordExportTooLargeError';
    this.total = total;
  }
}

// "1500.00": whole piastres to pounds without floating-point rounding.
function formatPounds(minor) {
  if (!Number.isSafeInteger(minor)) return null;
  const absolute = Math.abs(minor);
  return `${minor < 0 ? '-' : ''}${Math.trunc(absolute / 100)}.${String(absolute % 100).padStart(2, '0')}`;
}

// The requirement 98 fields, in the same order as the table.
export const FINANCIAL_RECORD_EXPORT_COLUMNS = [
  { header: 'Record ID', value: (record) => record.recordId },
  { header: 'Student ID', value: (record) => record.student.studentId },
  { header: 'Student name', value: (record) => record.student.name },
  { header: 'Request ID', value: (record) => record.request.id },
  { header: 'Amount', value: (record) => formatPounds(record.amount.minor) },
  { header: 'Currency', value: (record) => record.amount.currency },
  { header: 'Settlement option', value: (record) => SETTLEMENT_OPTIONS[record.settlementOption] ?? record.settlementOption },
  { header: 'Reference type', value: (record) => record.reference.type },
  { header: 'Reference', value: (record) => record.reference.value },
  { header: 'Date and time', value: (record) => formatCsvDateTime(record.relevantDate) },
  { header: 'Status', value: (record) => record.status },
];

// Requirement 127: every record matching the displayed search and filters (not just the
// current page), in the displayed order. It runs the list's own pipeline with the page
// widened to one row past the cap, so the export can never differ from the screen and the
// $facet count gives the exact total for the over-cap message in the same query.
export async function exportFinancialRecords(query) {
  const { collection, pipeline } = buildFinancialRecordPipeline({ ...query, skip: 0, limit: MAX_FINANCIAL_RECORD_EXPORT_ROWS + 1 });
  const [result] = await mongoose.connection.db.collection(collection).aggregate(pipeline, { allowDiskUse: true }).toArray();
  const total = result?.total?.[0]?.count ?? 0;
  if (total > MAX_FINANCIAL_RECORD_EXPORT_ROWS) throw new FinancialRecordExportTooLargeError(total);
  return toCsv((result?.records ?? []).map(toFinancialRecordDto), FINANCIAL_RECORD_EXPORT_COLUMNS);
}

// Aggregation results are already plain objects (the driver equivalent of .lean()).
export async function listFinancialRecords(query) {
  const { collection, pipeline } = buildFinancialRecordPipeline(query);
  const [result] = await mongoose.connection.db.collection(collection).aggregate(pipeline).toArray();
  const total = result?.total?.[0]?.count ?? 0;
  return {
    records: (result?.records ?? []).map(toFinancialRecordDto),
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit),
    },
  };
}
