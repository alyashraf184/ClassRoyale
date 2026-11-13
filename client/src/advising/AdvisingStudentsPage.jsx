import useNavigationState from '../hooks/useNavigationState.js';
import Dropdown from '../components/Dropdown.jsx';
import { Fragment, useEffect, useRef, useState } from 'react';
import { Filter } from 'lucide-react';
import AdvisingStudentDetails from './AdvisingStudentDetails.jsx';
import LoadingState from '../components/LoadingState.jsx';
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
  const [filters, setFilters] = useState({});
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [options, setOptions] = useState({
    advisors: [], majors: [], semesters: [], academicStandings: [], blockingSteps: [],
    workflowStatuses: [], advisingReasons: [], pendingRequestTypes: [],
    accountStatuses: [{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }],
  });
  const [selectedStudentId, setSelectedStudentId] = useNavigationState(null);
  const returnPosition = useRef(null);
  const activeFilterCount = Object.values(filters).filter((values) => values.length > 0).length;
  const hasFilters = activeFilterCount > 0;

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
    setFilters((current) => ({ ...current, [key]: value }));
  }

  function clearAll() {
    setSearchInput('');
    setSearch('');
    setFilters({});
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
        for (const [key, values] of Object.entries(filters)) {
          for (const value of values) params.append(key, value);
        }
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

  return (
    <section className="student-directory advising-students-page" aria-labelledby="advising-students-title">
      <div className="admin-panel-heading">
        <div>
          <p className="eyebrow">ADVISING</p>
          <h2 id="advising-students-title">Student directory</h2>
        </div>
        <div className="advising-directory-actions">
          <button className="text-button" type="button" disabled={loading} onClick={() => setRefresh((value) => value + 1)}>Refresh list</button>
          <button className="text-button" type="button" onClick={onBack}>Back to overview</button>
        </div>
      </div>
      <form className="student-directory-filters" role="search" onSubmit={(event) => event.preventDefault()}>
        <input aria-label="Search advising students" id="advising-student-search" type="search" maxLength={200} value={searchInput}
          placeholder="Search by name, email or student ID" onChange={(event) => {
              setSearchInput(event.target.value);
              setSearch(event.target.value.trim());
            }} />
        <button
          className="student-directory-filter-button"
          type="button"
          aria-label={`Filters${activeFilterCount ? `, ${activeFilterCount} active` : ''}`}
          aria-expanded={filtersOpen}
          aria-controls="advising-student-filter-menu"
          onClick={() => setFiltersOpen((open) => !open)}
        >
          <Filter size={17} aria-hidden="true" />
          Filters{activeFilterCount ? ` (${activeFilterCount})` : ''}
        </button>
        <button className="text-button" type="button" disabled={!searchInput && !search && !activeFilterCount} onClick={clearAll}>Clear all</button>
      </form>
      {filtersOpen && (
        <div className="student-directory-filter-menu" id="advising-student-filter-menu" hidden={!filtersOpen}>
          <p className="filter-menu-heading">Filter advising students</p>
          <div className="advising-search-field">
            <label htmlFor="advising-filter-advisor">Assigned Advisor</label>
            <Dropdown multiple id="advising-filter-advisor" value={filters.advisor || []} onChange={(event) => changeFilter('advisor', event.target.value)}>
              <option value="">All advisors</option><option value="me">My assigned students</option><option value="unassigned">Unassigned students</option>
              {options.advisors.map((advisor) => <option key={advisor.id} value={advisor.id}>{advisor.fullName} — {advisor.email}</option>)}
            </Dropdown>
          </div>
          {[
            ['major', 'Major', options.majors.map((value) => ({ value, label: value }))],
            ['semester', 'Current semester', options.semesters.map((value) => ({ value, label: value }))],
            ['academicStanding', 'Academic standing', options.academicStandings.map((value) => ({ value, label: value }))],
            ['advisingReason', 'Advising reason', options.advisingReasons],
            ['workflowStatus', 'Schedule status', options.workflowStatuses.map((value) => ({ value, label: value }))],
            ['blockingStep', 'Blocking step', options.blockingSteps.map((value) => ({ value, label: value }))],
            ['pendingRequestType', 'Pending-request type', options.pendingRequestTypes],
            ['accountStatus', 'Account status', options.accountStatuses],
          ].map(([key, label, values]) => <div className="advising-search-field" key={key}>
            <label htmlFor={`advising-filter-${key}`}>{label}</label>
            <Dropdown multiple id={`advising-filter-${key}`} value={filters[key] || []} onChange={(event) => changeFilter(key, event.target.value)}>
              <option value="">All</option>
              {values.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </Dropdown>
          </div>)}
          {activeFilterCount > 0 && <button className="text-button" type="button" onClick={() => setFilters({})}>Clear filters</button>}
        </div>
      )}
      {loading ? <LoadingState label="Loading advising students" /> : error ? (
        <div role="alert" className="advising-directory-error">
          <p>{error}</p>
          <button className="text-button" type="button" onClick={() => setRefresh((value) => value + 1)}>Try again</button>
        </div>
      ) : (
        <>
          <p role="status">{students.length} advising {students.length === 1 ? 'student' : 'students'}{search ? ` matching “${search}”` : ''}{hasFilters ? ' with the applied filters' : ''}</p>
          {students.length === 0 ? <p>{search || hasFilters ? 'No advising students match this search and filter combination. Adjust your selections or clear all search and filters.' : 'No advising students are available yet.'}</p> : (
            <div className="advising-directory-table-wrap" role="region" aria-label="Advising student list" tabIndex={0}>
              <table className="admin-table advising-directory-table">
                <caption className="advising-directory-caption">{search || hasFilters ? 'Advising student search and filter results' : 'All advising students'}</caption>
                <thead><tr>
                  <th scope="col">Full name</th>
                  <th scope="col">Type</th><th scope="col">Major</th><th scope="col">Semester</th><th scope="col">Academic standing</th><th scope="col">Assigned advisor</th>
                  <th scope="col">Schedule status</th><th scope="col">Blocking step</th><th scope="col">Last updated</th>
                  <th scope="col">Account</th><th className="student-directory-actions-header" scope="col">Details</th>
                </tr></thead>
                <tbody>{students.map((student) => <Fragment key={student.id}><tr className={selectedStudentId === student.id ? 'advising-student-row-expanded' : ''}>
                  <th scope="row"><strong>{student.fullName}</strong><span className="student-directory-subtext">{student.studentId || 'No student ID'}</span><span className="student-directory-subtext">{student.email}</span></th>
                  <td>{student.studentType || 'Advising Student'}</td><td>{student.major || 'Not provided'}</td><td>{student.currentSemester || 'Not provided'}</td><td>{student.academicStanding || 'Not provided'}</td>
                  <td>{student.assignedAdvisor ? <><span>{student.assignedAdvisor.fullName}</span><br /><span className="advising-advisor-email">{student.assignedAdvisor.email}</span></> : 'Not assigned'}</td>
                  <td>{student.workflowStatus || 'Not available'}</td><td>{student.blockingStep || 'None recorded'}</td>
                  <td>{student.lastUpdated ? <time dateTime={student.lastUpdated}>{updateTime(student.lastUpdated)}</time> : 'Not available'}</td>
                  <td>{student.isActive ? 'Active' : 'Inactive'}</td>
                  <td className="student-directory-actions-cell"><button className="advising-detail-button" id={`advising-open-${student.id}`} type="button" aria-expanded={selectedStudentId === student.id} aria-label={`View advising details for ${student.fullName}`} onClick={() => setSelectedStudentId(selectedStudentId === student.id ? null : student.id)}>
                    {selectedStudentId === student.id ? 'Hide details' : 'View details'}
                  </button></td>
                </tr>
                {selectedStudentId === student.id && <tr className="advising-student-detail-row"><td colSpan="11"><AdvisingStudentDetails studentId={student.id} onBack={() => setSelectedStudentId(null)} onSessionExpired={onSessionExpired} /></td></tr>}
                </Fragment>)}</tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}
