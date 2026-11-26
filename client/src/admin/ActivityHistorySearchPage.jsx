import Button from '../components/Button.jsx';
import { useEffect, useState } from 'react';
import Dropdown from '../components/Dropdown.jsx';
import LoadingState from '../components/LoadingState.jsx';
import { exportLimitMessage, saveCsvDownload } from './p7/download.js';
import useDebouncedSearch from './p7/useDebouncedSearch.js';

const PAGE_SIZE = 20;
const MAX_SEARCH_LENGTH = 100;

const SEARCH_FIELDS = [
  ['any', 'All searchable fields'],
  ['studentId', 'Student ID (exact)'],
  ['staffName', 'Staff name'],
  ['staffEmail', 'Staff GUC email'],
];

const ROLE_LABELS = { advisor: 'Advisor', coordinator: 'Coordinator', administrator: 'Administrator' };

function formatDate(value) {
  if (!value) return 'Not recorded';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Not recorded' : date.toLocaleString();
}

// Requirement 125 (Person 7): search the schedule activity history by student ID, or staff
// member's name or GUC email. The history's own panel (ScheduleActivityHistoryPanel, on the
// person-4-requirements branch) loads its own data and takes no rows, so it can't display
// these results without being edited. This table mirrors its columns instead; see
// docs/p7/ACTIVITY_HISTORY_CONTRACT.md.
export default function ActivityHistorySearchPage({ onSessionExpired }) {
  const [history, setHistory] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: PAGE_SIZE, total: 0, totalPages: 0 });
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  // Only the first load replaces the list; later searches keep the current results until new ones arrive.
  const [hasLoaded, setHasLoaded] = useState(false);
  const firstLoad = loading && !hasLoaded;
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [searchText, setSearchText] = useState('');
  const [searchField, setSearchField] = useState('any');
  // The search actually sent, applied SEARCH_DELAY_MS after the last change.
  const [search, setSearch] = useState({ q: '', field: 'any' });

  // Only a real change to the applied search starts a new search, never the first load,
  // so a page chosen meanwhile (e.g. "Next page" right after opening) is kept.
  useDebouncedSearch(searchText, searchField, search, setSearch, setPage);

  useEffect(() => {
    const controller = new AbortController();
    async function loadHistory() {
      setLoading(true);
      setError('');
      try {
        const params = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE) });
        if (search.q) {
          params.set('q', search.q);
          params.set('field', search.field);
        }
        const response = await fetch(`/api/activity-history-search?${params}`, {
          credentials: 'include', signal: controller.signal,
        });
        if (response.status === 401) { onSessionExpired(); return; }
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Unable to search schedule activity history.');
        if (controller.signal.aborted) return;
        // A page past the end (e.g. after entries changed) falls back to the last page.
        if (result.pagination.totalPages > 0 && page > result.pagination.totalPages) {
          setPage(result.pagination.totalPages);
          return;
        }
        setHistory(result.history);
        setPagination(result.pagination);
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure.message || 'Unable to search schedule activity history.');
      } finally {
        if (!controller.signal.aborted) { setLoading(false); setHasLoaded(true); }
      }
    }
    loadHistory();
    return () => controller.abort();
  }, [page, search, refresh, onSessionExpired]);

  function clearSearch() {
    setSearchText('');
    setSearchField('any');
  }

  // Requirement 126: export every entry matching the displayed search (not only this page).
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  // Shown as a calm notice, not an error, when the export limit is reached (429).
  const [exportLimitNotice, setExportLimitNotice] = useState('');
  // An export error describes the previous search; clear it when the search changes.
  useEffect(() => { setExportError(''); setExportLimitNotice(''); }, [search]);

  async function exportHistory() {
    setExporting(true);
    setExportError('');
    setExportLimitNotice('');
    try {
      const params = new URLSearchParams();
      if (search.q) {
        params.set('q', search.q);
        params.set('field', search.field);
      }
      const response = await fetch(`/api/activity-history-search/export?${params}`, { credentials: 'include', cache: 'no-store' });
      if (response.status === 401) { onSessionExpired(); return; }
      if (response.status === 429) {
        setExportLimitNotice(await exportLimitMessage(response));
        return;
      }
      if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        throw new Error(result.error || 'Unable to export schedule activity history.');
      }
      await saveCsvDownload(response, 'schedule-activity-history.csv');
    } catch (failure) {
      setExportError(failure.message || 'Unable to export schedule activity history.');
    } finally {
      setExporting(false);
    }
  }

  const firstShown = pagination.total ? (pagination.page - 1) * pagination.limit + 1 : 0;
  const lastShown = Math.min(pagination.page * pagination.limit, pagination.total);
  const fieldLabel = SEARCH_FIELDS.find(([value]) => value === search.field)?.[1] ?? '';

  return (
    <section className="mandatory-removal-requests" aria-labelledby="activity-history-search-title">
      <div className="admin-panel-heading">
        <div>
          <h2 id="activity-history-search-title">Activity history</h2>
        </div>
        <div className="advising-directory-actions">
          <Button
            type="button"
            disabled={exporting || loading || !!error || pagination.total === 0}
            title={search.q ? `Export all ${pagination.total} entries matching “${search.q}”` : `Export all ${pagination.total} entries`}
            onClick={exportHistory}
          >{exporting ? 'Exporting…' : 'Export CSV'}</Button>
          <Button variant="quiet" type="button" disabled={loading} onClick={() => setRefresh((value) => value + 1)}>Refresh</Button>
        </div>
      </div>
      <p className="workflow-dashboard-intro">Schedule processing and reopening activity for advising students, newest first.</p>
      {exportError && <p className="form-error" role="alert">{exportError}</p>}
      {exportLimitNotice && <p className="admin-notice" role="status">{exportLimitNotice}</p>}

      <form className="mandatory-removal-search" role="search" onSubmit={(event) => event.preventDefault()}>
        <label htmlFor="activity-history-search">Search
          <input
            id="activity-history-search"
            type="search"
            placeholder="Student ID, staff name or GUC email"
            maxLength={MAX_SEARCH_LENGTH}
            value={searchText}
            onChange={(event) => setSearchText(event.target.value)}
          />
        </label>
        <label htmlFor="activity-history-search-field">Search in
          <Dropdown id="activity-history-search-field" value={searchField} onChange={(event) => setSearchField(event.target.value)}>
            {SEARCH_FIELDS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </Dropdown>
        </label>
        {(searchText || searchField !== 'any') && <Button variant="quiet" type="button" onClick={clearSearch}>Clear search</Button>}
      </form>

      {firstLoad && <LoadingState label="Loading schedule activity history" />}
      {error && <div className="form-error" role="alert">
        <p>{error}</p>
        <Button type="button" onClick={() => setRefresh((value) => value + 1)}>Try again</Button>
      </div>}
      {!firstLoad && !error && !history.length && (search.q ? <div className="admin-empty" role="status">
        <p>No schedule activity matches “{search.q}”{search.field !== 'any' && ` in ${fieldLabel.toLowerCase()}`}.</p>
        {search.field !== 'staffName' && <p>Student IDs must match exactly; staff emails match from the start of the address.</p>}
        <Button variant="quiet" type="button" onClick={clearSearch}>Clear search</Button>
      </div> : <p className="admin-empty">No schedule activity has been recorded yet.</p>)}
      {!firstLoad && !error && history.length > 0 && <>
        <p className="mandatory-totals" role="status">
          Showing {firstShown}–{lastShown} of {pagination.total} {pagination.total === 1 ? 'entry' : 'entries'}
        </p>
        <div className="admin-table-wrap">
          <table className="admin-table workflow-dashboard-table">
            <caption className="visually-hidden">Schedule activity history, newest first</caption>
            <thead><tr>
              <th scope="col">Student ID</th>
              <th scope="col">Action</th>
              <th scope="col">Version</th>
              <th scope="col">Staff name</th>
              <th scope="col">GUC email</th>
              <th scope="col">Role</th>
              <th scope="col">Date &amp; time</th>
              <th scope="col">Reopening reason</th>
            </tr></thead>
            <tbody>{history.map((entry) => <tr key={entry.id}>
              <th scope="row">{entry.student.studentId || 'Not provided'}</th>
              <td>{entry.action || 'Not recorded'}</td>
              <td>{entry.scheduleVersion ?? 'Not recorded'}</td>
              <td>{entry.staff.name || 'Not recorded'}</td>
              <td>{entry.staff.email || 'Not recorded'}</td>
              <td>{ROLE_LABELS[entry.staff.role] || entry.staff.role || 'Not recorded'}</td>
              <td>{formatDate(entry.createdAt)}</td>
              <td>{entry.reason || '-'}</td>
            </tr>)}</tbody>
          </table>
        </div>
        {pagination.totalPages > 1 && <nav className="advising-directory-actions" aria-label="Activity history pages">
          <Button variant="quiet" type="button" disabled={loading || pagination.page <= 1} onClick={() => setPage((value) => value - 1)}>Previous page</Button>
          <span>Page {pagination.page} of {pagination.totalPages}</span>
          <Button variant="quiet" type="button" disabled={loading || pagination.page >= pagination.totalPages} onClick={() => setPage((value) => value + 1)}>Next page</Button>
        </nav>}
      </>}
    </section>
  );
}
