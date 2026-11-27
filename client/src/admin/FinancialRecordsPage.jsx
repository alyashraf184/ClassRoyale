import Button from '../components/Button.jsx';
import useNavigationState from '../hooks/useNavigationState.js';
import { useEffect, useState } from 'react';
import Dropdown from '../components/Dropdown.jsx';
import LoadingState from '../components/LoadingState.jsx';
import { exportLimitMessage, saveCsvDownload } from './p7/download.js';
import useDebouncedSearch from './p7/useDebouncedSearch.js';
import { ReversalAction, ReversalHistory } from './p7/ReversalPanel.jsx';
import './p7/p7.css';

const PAGE_SIZE = 20;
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

// Requirement 100: status filter values, as Person 6 stores them. Keep in step with
// FINANCIAL_RECORD_STATUSES in server/src/services/financialRecordSources.js.
const STATUS_OPTIONS = [
  ['Paid', 'Paid'],
  ['Refunded', 'Refunded'],
  ['Deferred', 'Deferred (unpaid)'],
  ['Cancelled', 'Cancelled'],
];

const METHOD_LABELS = { Wallet: 'Wallet', Gateway: 'Card gateway', Installment: 'Next installment' };

const EMPTY_FILTERS = { dateFrom: '', dateTo: '', settlementOption: '', status: '' };

// The search and filter parameters shared by the list and the export (req 127), so the
// export always matches the screen.
function recordQueryParams(search, filters) {
  const params = new URLSearchParams();
  if (search.q) {
    params.set('q', search.q);
    params.set('field', search.field);
  }
  for (const [name, value] of Object.entries(filters)) {
    if (value) params.set(name, value);
  }
  return params;
}

// Requirement 100: the current view (search, filters, page) lives in the page URL's query
// string, so Back, refresh and Export all use the same view. Keys are prefixed so they
// never collide with other pages; the app's own #/view part of the URL is left alone.
const URL_KEYS = {
  q: 'fr_q', field: 'fr_field', dateFrom: 'fr_from', dateTo: 'fr_to', settlementOption: 'fr_settlement', status: 'fr_status', page: 'fr_page',
};

function readViewFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const get = (key) => params.get(URL_KEYS[key]) ?? '';
  const q = get('q').trim().slice(0, MAX_SEARCH_LENGTH);
  const field = q && SEARCH_FIELDS.some(([value]) => value === get('field')) ? get('field') : 'any';
  const page = Number(get('page'));
  return {
    search: { q, field },
    filters: {
      dateFrom: get('dateFrom'),
      dateTo: get('dateTo'),
      settlementOption: Object.hasOwn(SETTLEMENT_LABELS, get('settlementOption')) ? get('settlementOption') : '',
      status: STATUS_OPTIONS.some(([value]) => value === get('status')) ? get('status') : '',
    },
    page: Number.isSafeInteger(page) && page > 0 ? page : 1,
  };
}

function writeViewToUrl({ search, filters, page }) {
  const params = new URLSearchParams(window.location.search);
  const values = { q: search.q, field: search.q ? search.field : '', ...filters, page: page > 1 ? String(page) : '' };
  for (const [key, name] of Object.entries(URL_KEYS)) {
    if (values[key]) params.set(name, values[key]);
    else params.delete(name);
  }
  const query = params.toString();
  const next = `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`;
  if (next !== `${window.location.pathname}${window.location.search}${window.location.hash}`) {
    window.history.pushState(window.history.state, '', next);
  }
}

const sameSearch = (a, b) => a.q === b.q && a.field === b.field;
const sameFilters = (a, b) => Object.keys(EMPTY_FILTERS).every((key) => a[key] === b[key]);

// Shown instead of the empty state when the server reports Person 6 source collections it
// could not find, so missing data never looks like "no records".
function SourcesMissingNotice({ names }) {
  return (
    <div className="admin-notice" role="status">
      <p><strong>Extra-hours data isn't available yet — source not found.</strong></p>
      <p>Missing: {names.join(', ')}. Records will appear once this data exists.</p>
    </div>
  );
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
  // Requirement 100: the starting view comes from the URL (see readViewFromUrl).
  const [initialView] = useState(readViewFromUrl);
  const [page, setPage] = useState(initialView.page);
  const [filters, setFilters] = useState(initialView.filters);
  const [loading, setLoading] = useState(true);
  // Only the first load replaces the list; later searches keep the current results until new ones arrive.
  const [hasLoaded, setHasLoaded] = useState(false);
  const firstLoad = loading && !hasLoaded;
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  // Person 6 source collections the server could not find (meta.sourcesMissing).
  const [sourcesMissing, setSourcesMissing] = useState([]);
  const [detailsSourcesMissing, setDetailsSourcesMissing] = useState([]);
  const [searchText, setSearchText] = useState(initialView.search.q);
  const [searchField, setSearchField] = useState(initialView.search.field);
  // The search actually sent, applied SEARCH_DELAY_MS after the last change.
  const [search, setSearch] = useState(initialView.search);
  // Requirement 101: the opened record. The list, search and page state above stay as they
  // are while the details view is shown, so going back returns to the same results.
  const [selectedRecordId, setSelectedRecordId] = useNavigationState('');
  const [details, setDetails] = useState(null);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsError, setDetailsError] = useState('');
  const [detailsRefresh, setDetailsRefresh] = useState(0);
  // Requirement 102: the confirmation shown after a refund or cancellation.
  const [reversalMessage, setReversalMessage] = useState('');
  useEffect(() => { setReversalMessage(''); }, [selectedRecordId]);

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
        if (!controller.signal.aborted) {
          setDetails(result.record);
          setDetailsSourcesMissing(result.meta?.sourcesMissing ?? []);
        }
      } catch (failure) {
        if (!controller.signal.aborted) setDetailsError(failure.message || 'Unable to load this financial record.');
      } finally {
        if (!controller.signal.aborted) setDetailsLoading(false);
      }
    }
    loadDetails();
    return () => controller.abort();
  }, [selectedRecordId, detailsRefresh, onSessionExpired]);

  // Only a real change starts a new search, so a page restored from the URL is kept.
  useDebouncedSearch(searchText, searchField, search, setSearch, setPage);

  // Requirement 100: keep the URL in step with the view, and follow Back/Forward.
  useEffect(() => {
    writeViewToUrl({ search, filters, page });
  }, [search, filters, page]);

  useEffect(() => {
    function followHistory() {
      const view = readViewFromUrl();
      setSearch((current) => (sameSearch(current, view.search) ? current : view.search));
      setSearchText(view.search.q);
      setSearchField(view.search.field);
      setFilters((current) => (sameFilters(current, view.filters) ? current : view.filters));
      setPage(view.page);
    }
    window.addEventListener('popstate', followHistory);
    return () => window.removeEventListener('popstate', followHistory);
  }, []);

  // Requirement 100: changing any filter starts again from the first page.
  function updateFilter(name, value) {
    setFilters((current) => ({ ...current, [name]: value }));
    setPage(1);
  }

  function clearFilters() {
    setFilters(EMPTY_FILTERS);
    setPage(1);
  }

  const filtersActive = Object.values(filters).some(Boolean);

  useEffect(() => {
    const controller = new AbortController();
    async function loadRecords() {
      setLoading(true);
      setError('');
      try {
        const params = recordQueryParams(search, filters);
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
        setSourcesMissing(result.meta?.sourcesMissing ?? []);
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure.message || 'Unable to load extra-hours financial records.');
      } finally {
        if (!controller.signal.aborted) { setLoading(false); setHasLoaded(true); }
      }
    }
    loadRecords();
    return () => controller.abort();
  }, [page, search, filters, refresh, onSessionExpired]);

  function clearSearch() {
    setSearchText('');
    setSearchField('any');
  }

  // Requirement 127: export every record matching the displayed search and filters.
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  // Shown as a calm notice, not an error, when the export limit is reached (429).
  const [exportLimitNotice, setExportLimitNotice] = useState('');
  // An export error describes the previous view; clear it when the search or filters change.
  useEffect(() => { setExportError(''); setExportLimitNotice(''); }, [search, filters]);

  async function exportRecords() {
    setExporting(true);
    setExportError('');
    setExportLimitNotice('');
    try {
      const response = await fetch(`/api/extra-hours-financial-records/export?${recordQueryParams(search, filters)}`, { credentials: 'include', cache: 'no-store' });
      if (response.status === 401) { onSessionExpired(); return; }
      if (response.status === 429) {
        setExportLimitNotice(await exportLimitMessage(response));
        return;
      }
      if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        throw new Error(result.error || 'Unable to export extra-hours financial records.');
      }
      await saveCsvDownload(response, 'extra-hours-financial-records.csv');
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
            <h2 id="financial-record-detail-title">Financial record details</h2>
          </div>
          <div className="advising-directory-actions">
            <Button variant="quiet" type="button" onClick={() => setSelectedRecordId('')}>Back to results</Button>
            <Button variant="quiet" type="button" disabled={detailsLoading} onClick={() => setDetailsRefresh((value) => value + 1)}>Refresh details</Button>
          </div>
        </div>
        {detailsLoading && <LoadingState label="Loading financial record details" />}
        {!detailsLoading && !detailsError && detailsSourcesMissing.length > 0 && <SourcesMissingNotice names={detailsSourcesMissing} />}
        {detailsError && <div className="form-error" role="alert">
          <p>{detailsError}</p>
          <Button type="button" onClick={() => setDetailsRefresh((value) => value + 1)}>Try again</Button>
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
            <div><dt>Settled by</dt><dd>{METHOD_LABELS[settlement.method] || settlement.method || 'Not recorded'}</dd></div>
            <div><dt>Created</dt><dd>{formatDate(settlement.createdAt)}</dd></div>
            <div><dt>Last updated</dt><dd>{formatDate(settlement.updatedAt)}</dd></div>
          </dl>

          <h3>{details.reversal?.kind === 'cancellation' ? 'Cancel deferred charge' : 'Refund'}</h3>
          {reversalMessage && <p className="admin-notice" role="status">{reversalMessage}</p>}
          <ReversalAction
            record={details}
            onSessionExpired={onSessionExpired}
            onReversed={(record, message) => {
              setDetails(record);
              setReversalMessage(message || 'Done.');
              setRefresh((value) => value + 1);
            }}
          />

          <h3>Reversal history</h3>
          <ReversalHistory entries={details.reversalHistory} />
        </>}
      </section>
    );
  }

  return (
    <section className="mandatory-removal-requests" aria-labelledby="financial-records-title">
      <div className="admin-panel-heading">
        <div>
          <h2 id="financial-records-title">Financial records</h2>
        </div>
        <div className="advising-directory-actions">
          <Button
            type="button"
            disabled={exporting || loading || !!error || pagination.total === 0 || sourcesMissing.length > 0}
            title={sourcesMissing.length > 0 ? 'Export is unavailable until the extra-hours data source exists' : (search.q || filtersActive) ? `Export all ${pagination.total} records matching the current search and filters` : `Export all ${pagination.total} records`}
            onClick={exportRecords}
          >{exporting ? 'Exporting…' : 'Export CSV'}</Button>
          <Button variant="quiet" type="button" disabled={loading} onClick={() => setRefresh((value) => value + 1)}>Refresh</Button>
        </div>
      </div>
      <p className="workflow-dashboard-intro">Paid and deferred extra-hours charges, newest first.</p>
      {exportError && <p className="form-error" role="alert">{exportError}</p>}
      {exportLimitNotice && <p className="admin-notice" role="status">{exportLimitNotice}</p>}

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
        {(searchText || searchField !== 'any') && <Button variant="quiet" type="button" onClick={clearSearch}>Clear search</Button>}
      </form>

      <form className="mandatory-removal-search" aria-label="Filter financial records" onSubmit={(event) => event.preventDefault()}>
        <label htmlFor="financial-records-date-from">Date from
          <input
            id="financial-records-date-from"
            type="date"
            value={filters.dateFrom}
            max={filters.dateTo || undefined}
            onChange={(event) => updateFilter('dateFrom', event.target.value)}
          />
        </label>
        <label htmlFor="financial-records-date-to">Date to
          <input
            id="financial-records-date-to"
            type="date"
            value={filters.dateTo}
            min={filters.dateFrom || undefined}
            onChange={(event) => updateFilter('dateTo', event.target.value)}
          />
        </label>
        <label htmlFor="financial-records-settlement">Settlement option
          <Dropdown id="financial-records-settlement" value={filters.settlementOption} onChange={(event) => updateFilter('settlementOption', event.target.value)}>
            <option value="">All settlement options</option>
            {Object.entries(SETTLEMENT_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </Dropdown>
        </label>
        <label htmlFor="financial-records-status">Status
          <Dropdown id="financial-records-status" value={filters.status} onChange={(event) => updateFilter('status', event.target.value)}>
            <option value="">All statuses</option>
            {STATUS_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </Dropdown>
        </label>
        {filtersActive && <Button variant="quiet" type="button" onClick={clearFilters}>Clear filters</Button>}
      </form>

      {firstLoad && <LoadingState label="Loading extra-hours financial records" />}
      {error && <div className="form-error" role="alert">
        <p>{error}</p>
        <Button type="button" onClick={() => setRefresh((value) => value + 1)}>Try again</Button>
      </div>}
      {!firstLoad && !error && sourcesMissing.length > 0 && <SourcesMissingNotice names={sourcesMissing} />}
      {!firstLoad && !error && !sourcesMissing.length && !records.length && (search.q ? <div className="admin-empty" role="status">
        <p>No extra-hours financial records match “{search.q}”{search.field !== 'any' && ` in ${SEARCH_FIELDS.find(([value]) => value === search.field)[1].toLowerCase()}`}{filtersActive && ' with the current filters'}.</p>
        {search.field === 'requestId' && <p>Request IDs are matched exactly and are 24 characters long (letters a–f and digits).</p>}
        <Button variant="quiet" type="button" onClick={clearSearch}>Clear search</Button>
        {filtersActive && <Button variant="quiet" type="button" onClick={clearFilters}>Clear filters</Button>}
      </div> : filtersActive ? <div className="admin-empty" role="status">
        <p>No extra-hours financial records match the current filters.</p>
        <Button variant="quiet" type="button" onClick={clearFilters}>Clear filters</Button>
      </div> : <p className="admin-empty">No extra-hours financial records have been recorded yet.</p>)}
      {!firstLoad && !error && records.length > 0 && <>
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
            <tbody>{records.map((record) => <tr key={record.recordId} onClick={() => setSelectedRecordId(record.recordId)} className="p7-clickable-row">
              <th scope="row">
                {record.student.name || 'Unknown student'}
                <span className="student-directory-subtext">{record.student.studentId || 'Student ID not provided'}</span>
              </th>
              <td className="p7-wrap-id">{record.request.id || 'Not recorded'}</td>
              <td>{formatAmount(record.amount)}</td>
              <td>{SETTLEMENT_LABELS[record.settlementOption] || record.settlementOption || 'Not recorded'}</td>
              <td>
                {record.reference.value || 'Not recorded'}
                <span className="student-directory-subtext">{REFERENCE_LABELS[record.reference.type] || record.reference.type}</span>
              </td>
              <td>{formatDate(record.relevantDate)}</td>
              <td>{record.status || 'Not recorded'}</td>
              <td>
                <Button
                  variant="quiet"
                  type="button"
                  aria-label={`Open ${record.reference.value || 'financial record'} for ${record.student.name || 'unknown student'}`}
                  onClick={(event) => { event.stopPropagation(); setSelectedRecordId(record.recordId); }}
                >Open details</Button>
              </td>
            </tr>)}</tbody>
          </table>
        </div>
        {pagination.totalPages > 1 && <nav className="advising-directory-actions" aria-label="Financial records pages">
          <Button variant="quiet" type="button" disabled={loading || pagination.page <= 1} onClick={() => setPage((value) => value - 1)}>Previous page</Button>
          <span>Page {pagination.page} of {pagination.totalPages}</span>
          <Button variant="quiet" type="button" disabled={loading || pagination.page >= pagination.totalPages} onClick={() => setPage((value) => value + 1)}>Next page</Button>
        </nav>}
      </>}
    </section>
  );
}
