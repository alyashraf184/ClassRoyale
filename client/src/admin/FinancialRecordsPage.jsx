import useNavigationState from '../hooks/useNavigationState.js';
import { useEffect, useState } from 'react';
import Dropdown from '../components/Dropdown.jsx';
import LoadingState from '../components/LoadingState.jsx';

const PAGE_SIZE = 20;
const SEARCH_DELAY_MS = 300;
const MAX_SEARCH_LENGTH = 100;

// Requirement 99: what the search box is matched against.
const SEARCH_FIELDS = [
  ['any', 'All searchable fields'],
  ['studentId', 'Student ID'],
  ['requestId', 'Request ID'],
  ['transactionReference', 'Transaction reference'],
  ['deferredReference', 'Deferred-charge reference'],
];

const SETTLEMENT_LABELS = {
  pay_now: 'Paid now',
  defer_to_next_installment: 'Deferred to next installment',
};

const REFERENCE_LABELS = {
  transaction: 'Transaction',
  deferred: 'Deferred charge',
};

function formatDate(value) {
  if (!value) return 'Not recorded';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Not recorded' : date.toLocaleString();
}

// The search and filter parameters shared by the list and the export (req 127), so the
// export always matches the screen. Requirement 100 adds its filters here.
function recordQueryParams(search) {
  const params = new URLSearchParams();
  if (search.q) {
    params.set('q', search.q);
    params.set('field', search.field);
  }
  return params;
}

// Amounts arrive as whole piastres (1 EGP = 100).
function formatAmount(amount) {
  if (!amount || !Number.isSafeInteger(amount.minor)) return 'Not recorded';
  const pounds = Math.trunc(amount.minor / 100);
  const piastres = String(amount.minor % 100).padStart(2, '0');
  return `${amount.currency} ${pounds.toLocaleString()}.${piastres}`;
}

// Requirement 98 (Person 7): Coordinators and Administrators view extra-hours financial
// records. Search (99), filters (100), details (101) and export (127) build on this page.
export default function FinancialRecordsPage({ onSessionExpired }) {
  const [records, setRecords] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: PAGE_SIZE, total: 0, totalPages: 0 });
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [searchText, setSearchText] = useState('');
  const [searchField, setSearchField] = useState('any');
  // The search actually sent, applied SEARCH_DELAY_MS after the last change.
  const [search, setSearch] = useState({ q: '', field: 'any' });
  // Requirement 101: the opened record. The list, search and page state above stay as they
  // are while the details view is shown, so going back returns to the same results.
  const [selectedRecordId, setSelectedRecordId] = useNavigationState('');
  const [details, setDetails] = useState(null);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsError, setDetailsError] = useState('');
  const [detailsRefresh, setDetailsRefresh] = useState(0);

  useEffect(() => {
    if (!selectedRecordId) return undefined;
    const controller = new AbortController();
    async function loadDetails() {
      setDetailsLoading(true);
      setDetailsError('');
      setDetails(null);
      try {
        const response = await fetch(`/api/extra-hours-financial-records/${encodeURIComponent(selectedRecordId)}`, {
          credentials: 'include', signal: controller.signal,
        });
        if (response.status === 401) { onSessionExpired(); return; }
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Unable to load this financial record.');
        if (!controller.signal.aborted) setDetails(result.record);
      } catch (failure) {
        if (!controller.signal.aborted) setDetailsError(failure.message || 'Unable to load this financial record.');
      } finally {
        if (!controller.signal.aborted) setDetailsLoading(false);
      }
    }
    loadDetails();
    return () => controller.abort();
  }, [selectedRecordId, detailsRefresh, onSessionExpired]);

  useEffect(() => {
    const timer = setTimeout(() => {
      const q = searchText.trim();
      // Without search text the field is irrelevant, so changing it alone reloads nothing.
      const next = { q, field: q ? searchField : 'any' };
      setSearch((current) => (current.q === next.q && current.field === next.field ? current : next));
      // A new search always starts from the first page.
      setPage(1);
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [searchText, searchField]);

  useEffect(() => {
    const controller = new AbortController();
    async function loadRecords() {
      setLoading(true);
      setError('');
      try {
        const params = recordQueryParams(search);
        params.set('page', String(page));
        params.set('limit', String(PAGE_SIZE));
        const response = await fetch(`/api/extra-hours-financial-records?${params}`, {
          credentials: 'include', signal: controller.signal,
        });
        if (response.status === 401) { onSessionExpired(); return; }
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Unable to load extra-hours financial records.');
        if (controller.signal.aborted) return;
        // A page past the end (e.g. after records changed) falls back to the last page.
        if (result.pagination.totalPages > 0 && page > result.pagination.totalPages) {
          setPage(result.pagination.totalPages);
          return;
        }
        setRecords(result.records);
        setPagination(result.pagination);
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure.message || 'Unable to load extra-hours financial records.');
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    loadRecords();
    return () => controller.abort();
  }, [page, search, refresh, onSessionExpired]);

  function clearSearch() {
    setSearchText('');
    setSearchField('any');
  }

  // Requirement 127: export every record matching the displayed search and filters.
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  // An export error describes the previous search; clear it when the search changes.
  useEffect(() => { setExportError(''); }, [search]);

  async function exportRecords() {
    setExporting(true);
    setExportError('');
    try {
      const response = await fetch(`/api/extra-hours-financial-records/export?${recordQueryParams(search)}`, { credentials: 'include', cache: 'no-store' });
      if (response.status === 401) { onSessionExpired(); return; }
      if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        throw new Error(result.error || 'Unable to export extra-hours financial records.');
      }
      const blob = await response.blob();
      const suppliedName = /filename="([^"]+)"/.exec(response.headers.get('Content-Disposition') || '')?.[1];
      const filename = suppliedName && /^[A-Za-z0-9-]+\.csv$/.test(suppliedName) ? suppliedName : 'extra-hours-financial-records.csv';
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch (failure) {
      setExportError(failure.message || 'Unable to export extra-hours financial records.');
    } finally {
      setExporting(false);
    }
  }

  const firstShown = pagination.total ? (pagination.page - 1) * pagination.limit + 1 : 0;
  const lastShown = Math.min(pagination.page * pagination.limit, pagination.total);

  if (selectedRecordId) {
    const request = details?.request;
    const settlement = details?.settlement;
    return (
      <section className="mandatory-removal-requests" aria-labelledby="financial-record-detail-title">
        <div className="admin-panel-heading">
          <div>
            <p className="eyebrow">FINANCE</p>
            <h2 id="financial-record-detail-title">Financial record details</h2>
          </div>
          <div className="advising-directory-actions">
            <button className="text-button" type="button" onClick={() => setSelectedRecordId('')}>Back to results</button>
            <button className="text-button" type="button" disabled={detailsLoading} onClick={() => setDetailsRefresh((value) => value + 1)}>Refresh details</button>
          </div>
        </div>
        {detailsLoading && <LoadingState label="Loading financial record details" />}
        {detailsError && <div className="form-error" role="alert">
          <p>{detailsError}</p>
          <button className="text-button" type="button" onClick={() => setDetailsRefresh((value) => value + 1)}>Try again</button>
        </div>}
        {details && <>
          <h3>Record</h3>
          <dl className="mandatory-removal-detail-grid">
            <div><dt>Student</dt><dd>{details.student.name || 'Unknown student'}</dd></div>
            <div><dt>Student ID</dt><dd>{details.student.studentId || 'Not provided'}</dd></div>
            <div><dt>Amount</dt><dd>{formatAmount(details.amount)}</dd></div>
            <div><dt>Settlement option</dt><dd>{SETTLEMENT_LABELS[details.settlementOption] || details.settlementOption || 'Not recorded'}</dd></div>
            <div><dt>{REFERENCE_LABELS[details.reference.type] || 'Reference'} reference</dt><dd>{details.reference.value || 'Not recorded'}</dd></div>
            <div><dt>Date</dt><dd>{formatDate(details.relevantDate)}</dd></div>
            <div><dt>Status</dt><dd>{details.status || 'Not recorded'}</dd></div>
            <div><dt>Record ID</dt><dd>{details.recordId}</dd></div>
          </dl>

          <h3>Extra-hours request</h3>
          {request.found ? <dl className="mandatory-removal-detail-grid">
            <div><dt>Request ID</dt><dd>{request.id}</dd></div>
            <div><dt>Hours requested</dt><dd>{request.hoursRequested ?? 'Not recorded'}</dd></div>
            <div><dt>Request status</dt><dd>{request.status || 'Not recorded'}</dd></div>
            <div><dt>Submitted</dt><dd>{formatDate(request.submittedAt)}</dd></div>
            <div><dt>Decided</dt><dd>{formatDate(request.decidedAt)}</dd></div>
            <div><dt>Last updated</dt><dd>{formatDate(request.updatedAt)}</dd></div>
          </dl> : <p className="admin-empty">The related request{request.id ? ` (${request.id})` : ''} could not be found.</p>}

          <h3>{settlement.kind === 'deferred_charge' ? 'Deferred charge' : 'Payment'}</h3>
          <dl className="mandatory-removal-detail-grid">
            <div><dt>{REFERENCE_LABELS[settlement.reference.type] || 'Reference'} reference</dt><dd>{settlement.reference.value || 'Not recorded'}</dd></div>
            <div><dt>Amount</dt><dd>{formatAmount(settlement.amount)}</dd></div>
            <div><dt>{settlement.kind === 'deferred_charge' ? 'Deferred' : 'Paid'}</dt><dd>{formatDate(settlement.date)}</dd></div>
            <div><dt>Status</dt><dd>{settlement.status || 'Not recorded'}</dd></div>
            {settlement.kind === 'deferred_charge' && <div><dt>Installment</dt><dd>{settlement.installment || 'Not recorded'}</dd></div>}
            <div><dt>Created</dt><dd>{formatDate(settlement.createdAt)}</dd></div>
            <div><dt>Last updated</dt><dd>{formatDate(settlement.updatedAt)}</dd></div>
          </dl>

          <h3>Reversal history</h3>
          {/* Requirement 102 fills reversalHistory and renders its entries here. */}
          <p className="admin-empty">No refunds or cancellations have been recorded for this charge.</p>
        </>}
      </section>
    );
  }

  return (
    <section className="mandatory-removal-requests" aria-labelledby="financial-records-title">
      <div className="admin-panel-heading">
        <div>
          <p className="eyebrow">FINANCE</p>
          <h2 id="financial-records-title">Extra-Hours Financial Records</h2>
        </div>
        <div className="advising-directory-actions">
          <button
            className="text-button"
            type="button"
            disabled={exporting || loading || !!error || pagination.total === 0}
            title={search.q ? `Export all ${pagination.total} records matching “${search.q}”` : `Export all ${pagination.total} records`}
            onClick={exportRecords}
          >{exporting ? 'Exporting…' : 'Export CSV'}</button>
          <button className="text-button" type="button" disabled={loading} onClick={() => setRefresh((value) => value + 1)}>Refresh</button>
        </div>
      </div>
      <p className="workflow-dashboard-intro">Paid and deferred extra-hours charges, newest first.</p>
      {exportError && <p className="form-error" role="alert">{exportError}</p>}

      <form className="mandatory-removal-search" role="search" onSubmit={(event) => event.preventDefault()}>
        <label htmlFor="financial-records-search">Search
          <input
            id="financial-records-search"
            type="search"
            placeholder="Student ID, request ID or reference"
            maxLength={MAX_SEARCH_LENGTH}
            value={searchText}
            onChange={(event) => setSearchText(event.target.value)}
          />
        </label>
        <label htmlFor="financial-records-search-field">Search in
          <Dropdown id="financial-records-search-field" value={searchField} onChange={(event) => setSearchField(event.target.value)}>
            {SEARCH_FIELDS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </Dropdown>
        </label>
        {(searchText || searchField !== 'any') && <button className="text-button" type="button" onClick={clearSearch}>Clear search</button>}
      </form>

      {loading && <LoadingState label="Loading extra-hours financial records" />}
      {error && <div className="form-error" role="alert">
        <p>{error}</p>
        <button className="text-button" type="button" onClick={() => setRefresh((value) => value + 1)}>Try again</button>
      </div>}
      {!loading && !error && !records.length && (search.q ? <div className="admin-empty" role="status">
        <p>No extra-hours financial records match “{search.q}”{search.field !== 'any' && ` in ${SEARCH_FIELDS.find(([value]) => value === search.field)[1].toLowerCase()}`}.</p>
        {search.field === 'requestId' && <p>Request IDs are matched exactly and are 24 characters long (letters a–f and digits).</p>}
        <button className="text-button" type="button" onClick={clearSearch}>Clear search</button>
      </div> : <p className="admin-empty">No extra-hours financial records have been recorded yet.</p>)}
      {!loading && !error && records.length > 0 && <>
        <p className="mandatory-totals" role="status">
          Showing {firstShown}–{lastShown} of {pagination.total} {pagination.total === 1 ? 'record' : 'records'}
        </p>
        <div className="admin-table-wrap">
          <table className="admin-table workflow-dashboard-table">
            <caption className="visually-hidden">Extra-hours financial records, newest first</caption>
            <thead><tr>
              <th scope="col">Student</th>
              <th scope="col">Request</th>
              <th scope="col">Amount</th>
              <th scope="col">Settlement option</th>
              <th scope="col">Reference</th>
              <th scope="col">Date</th>
              <th scope="col">Status</th>
              <th scope="col">Details</th>
            </tr></thead>
            <tbody>{records.map((record) => <tr key={record.recordId} onClick={() => setSelectedRecordId(record.recordId)} style={{ cursor: 'pointer' }}>
              <th scope="row">
                {record.student.name || 'Unknown student'}
                <span className="student-directory-subtext">{record.student.studentId || 'Student ID not provided'}</span>
              </th>
              <td style={{ whiteSpace: 'normal', wordBreak: 'break-all', minWidth: '12ch' }}>{record.request.id || 'Not recorded'}</td>
              <td>{formatAmount(record.amount)}</td>
              <td>{SETTLEMENT_LABELS[record.settlementOption] || record.settlementOption || 'Not recorded'}</td>
              <td>
                {record.reference.value || 'Not recorded'}
                <span className="student-directory-subtext">{REFERENCE_LABELS[record.reference.type] || record.reference.type}</span>
              </td>
              <td>{formatDate(record.relevantDate)}</td>
              <td>{record.status || 'Not recorded'}</td>
              <td>
                <button
                  className="text-button"
                  type="button"
                  aria-label={`Open ${record.reference.value || 'financial record'} for ${record.student.name || 'unknown student'}`}
                  onClick={(event) => { event.stopPropagation(); setSelectedRecordId(record.recordId); }}
                >Open details</button>
              </td>
            </tr>)}</tbody>
          </table>
        </div>
        {pagination.totalPages > 1 && <nav className="advising-directory-actions" aria-label="Financial records pages">
          <button className="text-button" type="button" disabled={loading || pagination.page <= 1} onClick={() => setPage((value) => value - 1)}>Previous page</button>
          <span>Page {pagination.page} of {pagination.totalPages}</span>
          <button className="text-button" type="button" disabled={loading || pagination.page >= pagination.totalPages} onClick={() => setPage((value) => value + 1)}>Next page</button>
        </nav>}
      </>}
    </section>
  );
}
