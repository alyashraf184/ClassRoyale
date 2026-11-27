import mongoose from 'mongoose';
import User from '../models/User.js';
import { WALLET_CURRENCY } from '../models/WalletTransaction.js';
import { applyStudentIds, buildFinancialRecordQuery, FinancialRecordError } from './financialRecordQuery.js';
import {
  FINANCIAL_RECORD_DETAIL_FIELDS, FINANCIAL_RECORD_REQUEST_SOURCE, normaliseSourceStage, SETTLEMENT_OPTIONS,
} from './financialRecordSources.js';
import { formatCsvDateTime } from '../utils/csvExport.js';
import { listReversalHistory, reversalEligibility } from './extraHoursReversalService.js';
import {
  DETAIL_SOURCE_COLLECTIONS, findMissingFinancialRecordSources, LIST_SOURCE_COLLECTIONS,
} from './financialRecordSourceCheck.js';

// Requirement 98 (Person 7): one read-only list of extra-hours financial records, built from
// Person 6's payment and deferred-charge collections. Nothing is copied into a P7
// collection: one aggregation filters, sorts and cuts each source, merges them
// ($unionWith), sorts and pages the result, and joins only the page's students ($lookup);
// the total comes from one count per source, run in parallel. No N+1. A search on the GUC
// student ID (req 99) is resolved to user _ids first (resolveStudentSearch), so matching
// never needs a per-record lookup; the lookup below is only for showing the page's students.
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

// A student-ID search must be resolved (resolveStudentSearch / applyStudentIds) before a
// pipeline is built from the query.
function assertResolved(sources) {
  if (sources.some((part) => part.studentSearch)) throw new Error('Resolve the student-ID search before building the pipeline.');
}

// Requirement 100: one source's branch. Its own filters run first (on its raw fields, so its
// indexes can be used), then it is normalised, sorted newest first and cut to the first
// `take` records. Records past `take` in one source can never reach the requested page of
// the merged list, so the cut is safe.
// One source's documents (its baseMatch) that also satisfy the query's own conditions.
export function sourceMatch(source, rawMatch = {}) {
  const base = source.baseMatch ?? {};
  if (!Object.keys(rawMatch).length) return base;
  if (!Object.keys(base).length) return rawMatch;
  return { $and: [base, rawMatch] };
}

function sourceBranch({ source, rawMatch }, sort, take) {
  return [
    { $match: sourceMatch(source, rawMatch) },
    normaliseSourceStage(source),
    { $sort: sort },
    { $limit: take },
  ];
}

// The merged page: each included source's branch, merged ($unionWith), sorted again, then
// paged. Students are joined once, for the page only, to show their names and IDs.
// Returns null when the filters rule out every source.
export function buildFinancialRecordPipeline({ sources, sort, skip, limit }) {
  assertResolved(sources);
  if (!sources.length) return null;
  const take = skip + limit;
  const [first, ...rest] = sources;
  return {
    collection: first.source.collection,
    pipeline: [
      ...sourceBranch(first, sort, take),
      ...rest.map((part) => ({ $unionWith: { coll: part.source.collection, pipeline: sourceBranch(part, sort, take) } })),
      { $sort: sort },
      { $skip: skip },
      { $limit: limit },
      studentJoinStage(),
    ],
  };
}

// The total for the same query: one count per included source, run in parallel.
export function buildFinancialRecordCountPipelines({ sources }) {
  assertResolved(sources);
  return sources.map(({ source, rawMatch }) => ({
    collection: source.collection,
    pipeline: [{ $match: sourceMatch(source, rawMatch) }, { $count: 'count' }],
  }));
}

// Resolves the student-ID part of a search once, before the aggregation: the _ids of the
// users whose GUC student ID matches (read-only, only _id is read), then applyStudentIds.
export async function resolveStudentSearch(query) {
  if (!query.studentSearchPattern) return query;
  const users = await User.find({ 'studentProfile.studentId': query.studentSearchPattern }).select('_id').lean();
  return applyStudentIds(query, users.map((user) => user._id));
}

async function runFinancialRecordQuery(query, options = {}) {
  const db = mongoose.connection.db;
  const page = buildFinancialRecordPipeline(query);
  const [records, counts] = await Promise.all([
    page ? db.collection(page.collection).aggregate(page.pipeline, options).toArray() : [],
    Promise.all(buildFinancialRecordCountPipelines(query).map(({ collection, pipeline }) => (
      db.collection(collection).aggregate(pipeline).toArray()
    ))),
  ]);
  const total = counts.reduce((sum, [result]) => sum + (result?.count ?? 0), 0);
  return { records, total };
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
    return [{ $match: sourceMatch(source, { _id: recordId }) }, { $project: { ...$project, raw: '$$ROOT' } }];
  };
  const requestFields = Object.values(FINANCIAL_RECORD_REQUEST_SOURCE.fields);
  // The same builder as the list and export; with no filters it includes every source.
  const [first, ...rest] = buildFinancialRecordQuery().sources.map((part) => part.source);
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
    // Requirement 102: filled in by getFinancialRecord from extra_hours_reversals.
    reversalHistory: [],
  };
}

// Returns { record, meta }. When a source collection is missing, record is null (200, not
// 404 or 500) and meta.sourcesMissing names what is missing.
export async function getFinancialRecord(recordId) {
  const sourcesMissing = await findMissingFinancialRecordSources(DETAIL_SOURCE_COLLECTIONS);
  if (sourcesMissing.length) return { record: null, meta: { sourcesMissing } };
  const { collection, pipeline } = buildFinancialRecordDetailPipeline(recordId);
  const [record] = await mongoose.connection.db.collection(collection).aggregate(pipeline).toArray();
  if (!record) throw new FinancialRecordError('NOT_FOUND', 'Financial record not found.');
  const details = toFinancialRecordDetailsDto(record);
  // Requirement 102: the retained refunds and cancellations, and whether one is possible now.
  details.reversalHistory = await listReversalHistory(record._id);
  details.reversal = reversalEligibility(record.raw);
  return { record: details, meta: { sourcesMissing } };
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
// current page), in the displayed order, using the list's own query so the export can
// never differ from the screen. Nothing is collected in memory: the total is counted first
// (one count per source, summed) and an export over the cap is refused before any data is
// read; otherwise the merged list is opened as a cursor for the route to stream as CSV.
// Returns { cursor, sourcesMissing }. cursor is null when there is nothing to read (a
// missing source, or filters that leave no source); the CSV is then just its header row.
// The caller must close the cursor.
export async function openFinancialRecordExport(query) {
  const sourcesMissing = await findMissingFinancialRecordSources(LIST_SOURCE_COLLECTIONS);
  if (sourcesMissing.length) return { cursor: null, sourcesMissing };
  const resolved = await resolveStudentSearch(query);
  const db = mongoose.connection.db;
  const counts = await Promise.all(buildFinancialRecordCountPipelines(resolved).map(({ collection, pipeline }) => (
    db.collection(collection).aggregate(pipeline).toArray()
  )));
  const total = counts.reduce((sum, [result]) => sum + (result?.count ?? 0), 0);
  if (total > MAX_FINANCIAL_RECORD_EXPORT_ROWS) throw new FinancialRecordExportTooLargeError(total);
  // Limited to the cap, so records added between the count and the read can never push the
  // file past it.
  const exported = buildFinancialRecordPipeline({ ...resolved, skip: 0, limit: MAX_FINANCIAL_RECORD_EXPORT_ROWS });
  const cursor = exported ? db.collection(exported.collection).aggregate(exported.pipeline, { allowDiskUse: true }) : null;
  return { cursor, sourcesMissing };
}

// Aggregation results are already plain objects (the driver equivalent of .lean()).
// When a source collection is missing, the list is empty and meta.sourcesMissing names it.
export async function listFinancialRecords(query) {
  const sourcesMissing = await findMissingFinancialRecordSources(LIST_SOURCE_COLLECTIONS);
  if (sourcesMissing.length) {
    return { records: [], pagination: { page: query.page, limit: query.limit, total: 0, totalPages: 0 }, meta: { sourcesMissing } };
  }
  // A student-ID search with no matching students leaves no sources, so the result is
  // empty without reading the source collections.
  //
  // No allowDiskUse here, on purpose. The team's MongoDB tier is not recorded anywhere
  // (README: "local MongoDB or Atlas"), and on Atlas Free clusters allowDiskUse is ignored
  // while Flex clusters do not support it, so it cannot be relied on. It is also not needed:
  // every $sort in the list pipeline is directly followed by a $limit of at most
  // page × limit, so MongoDB keeps only those top records in memory instead of sorting the
  // whole collection (see buildFinancialRecordPipeline).
  const { records, total } = await runFinancialRecordQuery(await resolveStudentSearch(query));
  return {
    records: records.map(toFinancialRecordDto),
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit),
    },
    meta: { sourcesMissing },
  };
}
