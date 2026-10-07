import { useEffect, useRef, useState } from 'react';
import AdvisingStudentDetails from './AdvisingStudentDetails.jsx';
import './advising.css';

function updateTime(value) {
  if (!value) return 'Not available';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Not available' : date.toLocaleString();
}

export default function AdvisingStudentsPage({ onBack, onSessionExpired }) {
  const [students, setStudents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [filterInput, setFilterInput] = useState({});
  const [filters, setFilters] = useState({});
  const [options, setOptions] = useState({ advisors: [], majors: [], workflowStatuses: [], advisingReasons: [], pendingRequestTypes: [] });
  const [selectedStudentId, setSelectedStudentId] = useState(null);
  const returnPosition = useRef(null);
  const hasFilters = Object.values(filters).some(Boolean);
  const hasInputFilters = Object.values(filterInput).some(Boolean);

  useEffect(() => {
    if (selectedStudentId || !returnPosition.current) return;
    const position = returnPosition.current;
    const frame = requestAnimationFrame(() => {
      window.scrollTo(0, position.scroll);
      document.getElementById(`advising-open-${position.id}`)?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [selectedStudentId]);

  function changeFilter(key, value) {
    setFilterInput((current) => ({ ...current, [key]: value }));
  }

  function clearAll() {
    setSearchInput('');
    setSearch('');
    setFilterInput({});
    setFilters({});
    setRefresh((value) => value + 1);
  }

  function submitSearch(event) {
    event.preventDefault();
    setSearch(searchInput.trim());
    setFilters({ ...filterInput });
    setRefresh((value) => value + 1);
  }

  function clearSearch() {
    setSearchInput('');
    setSearch('');
    setRefresh((value) => value + 1);
  }

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setLoading(true);
      setError('');
      try {
        const params = new URLSearchParams();
        if (search) params.set('search', search);
        for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value);
        const response = await fetch(`/api/advising-students?${params}`, { credentials: 'include', signal: controller.signal });
        if (response.status === 401) { onSessionExpired(); return; }
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Unable to load advising students.');
        const optionsResponse = await fetch('/api/advising-students/filter-options', { credentials: 'include', signal: controller.signal });
        if (optionsResponse.status === 401) { onSessionExpired(); return; }
        const optionResult = await optionsResponse.json();
        if (!optionsResponse.ok) throw new Error(optionResult.error || 'Unable to load filter options.');
        if (!controller.signal.aborted) {
          setStudents(result.students);
          setOptions(optionResult);
        }
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure.message);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    load();
    return () => controller.abort();
  }, [refresh, search, filters]);

  if (selectedStudentId) return <AdvisingStudentDetails studentId={selectedStudentId} onBack={() => setSelectedStudentId(null)} onSessionExpired={onSessionExpired} />;

  return (
    <section className="advising-students-page" aria-labelledby="advising-students-title">
      <div className="advising-directory-heading">
        <div>
          <p className="eyebrow">ADVISING</p>
          <h1 id="advising-students-title">Advising students</h1>
        </div>
        <div className="advising-directory-actions">
          <button className="text-button" type="button" disabled={loading} onClick={() => setRefresh((value) => value + 1)}>Refresh list</button>
          <button className="text-button" type="button" onClick={onBack}>Back to overview</button>
        </div>
      </div>
      <p className="advising-directory-intro">All advising students, including students assigned to other advisors and students awaiting assignment.</p>
      <form className="advising-directory-search" role="search" onSubmit={submitSearch}>
        <div className="advising-search-field">
          <label htmlFor="advising-student-search">Search by student ID, full name or GUC email</label>
          <input id="advising-student-search" type="search" maxLength={200} value={searchInput}
            placeholder="For example, 64-12345" onChange={(event) => setSearchInput(event.target.value)} />
        </div>
        <button className="advising-search-button" type="submit">Apply search and filters</button>
        <button className="text-button" type="button" disabled={!searchInput && !search} onClick={clearSearch}>Clear search</button>
        <fieldset className="advising-directory-filters">
          <legend>Filter advising students</legend>
          <div className="advising-search-field">
            <label htmlFor="advising-filter-advisor">Advisor</label>
            <select id="advising-filter-advisor" value={filterInput.advisor || ''} onChange={(event) => changeFilter('advisor', event.target.value)}>
              <option value="">All advisors</option><option value="me">My assigned students</option><option value="unassigned">Unassigned students</option>
              {options.advisors.map((advisor) => <option key={advisor.id} value={advisor.id}>{advisor.fullName} — {advisor.email}</option>)}
            </select>
          </div>
          {[
            ['major', 'Major', options.majors.map((value) => ({ value, label: value }))],
            ['advisingReason', 'Advising reason', options.advisingReasons],
            ['workflowStatus', 'Schedule status', options.workflowStatuses.map((value) => ({ value, label: value }))],
            ['pendingRequestType', 'Pending-request type', options.pendingRequestTypes],
          ].map(([key, label, values]) => <div className="advising-search-field" key={key}>
            <label htmlFor={`advising-filter-${key}`}>{label}</label>
            <select id={`advising-filter-${key}`} value={filterInput[key] || ''} onChange={(event) => changeFilter(key, event.target.value)}>
              <option value="">All</option>
              {values.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </div>)}
        </fieldset>
        <p className="advising-filter-note">Reason and pending-request filters match recorded advising data. Students without that data remain visible when these filters are cleared.</p>
        <button className="text-button" type="button" disabled={!searchInput && !search && !hasFilters && !hasInputFilters} onClick={clearAll}>Clear all search and filters</button>
      </form>
      {loading ? <p role="status">Loading advising students…</p> : error ? (
        <div role="alert" className="advising-directory-error">
          <p>{error}</p>
          <button className="text-button" type="button" onClick={() => setRefresh((value) => value + 1)}>Try again</button>
        </div>
      ) : (
        <>
          <p role="status">{students.length} advising {students.length === 1 ? 'student' : 'students'}{search ? ` matching “${search}”` : ''}{hasFilters ? ' with the applied filters' : ''}</p>
          {students.length === 0 ? <p>{search || hasFilters ? 'No advising students match this search and filter combination. Adjust your selections or clear all search and filters.' : 'No advising students are available yet.'}</p> : (
            <div className="advising-directory-table-wrap" role="region" aria-label="Advising student list" tabIndex={0}>
              <table className="advising-directory-table">
                <caption className="advising-directory-caption">{search || hasFilters ? 'Advising student search and filter results' : 'All advising students'}</caption>
                <thead><tr>
                  <th scope="col">Full name</th><th scope="col">GUC email</th><th scope="col">Student ID</th>
                  <th scope="col">Major</th><th scope="col">Semester</th><th scope="col">Assigned advisor</th>
                  <th scope="col">Workflow status</th><th scope="col">Blocking step</th><th scope="col">Last updated</th>
                  <th scope="col">Details</th>
                </tr></thead>
                <tbody>{students.map((student) => <tr key={student.id}>
                  <th scope="row">{student.fullName}</th><td>{student.email}</td><td>{student.studentId || 'Not provided'}</td>
                  <td>{student.major || 'Not provided'}</td><td>{student.currentSemester || 'Not provided'}</td>
                  <td>{student.assignedAdvisor ? <><span>{student.assignedAdvisor.fullName}</span><br /><span className="advising-advisor-email">{student.assignedAdvisor.email}</span></> : 'Not assigned'}</td>
                  <td>{student.workflowStatus || 'Not available'}</td><td>{student.blockingStep || 'None recorded'}</td>
                  <td>{student.lastUpdated ? <time dateTime={student.lastUpdated}>{updateTime(student.lastUpdated)}</time> : 'Not available'}</td>
                  <td><button className="advising-detail-button" id={`advising-open-${student.id}`} type="button" aria-label={`View advising details for ${student.fullName}`} onClick={() => {
                    returnPosition.current = { id: student.id, scroll: window.scrollY };
                    setSelectedStudentId(student.id);
                  }}>View details</button></td>
                </tr>)}</tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}
