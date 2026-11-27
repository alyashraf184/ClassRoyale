import Button from '../components/Button.jsx';
import useNavigationState from '../hooks/useNavigationState.js';
import StudentDirectoryFilters, { useStudentDirectoryFilters } from '../components/StudentDirectoryFilters.jsx';
import StudentRegister from '../components/StudentRegister.jsx';
import { useEffect, useRef, useState } from 'react';
import { Filter, UserCheck } from 'lucide-react';
import AdvisingStudentDetails from './AdvisingStudentDetails.jsx';
import LoadingState from '../components/LoadingState.jsx';
import './advising.css';

export default function AdvisingStudentsPage({ onBack, onSessionExpired }) {
  const [students, setStudents] = useState([]);
  const [loading, setLoading] = useState(true);
  // Only the first load replaces the list; later searches keep the current results until new ones arrive.
  const [hasLoaded, setHasLoaded] = useState(false);
  const firstLoad = loading && !hasLoaded;
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  // Search after a short pause in typing, not on every keystroke.
  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchInput.trim()), 300);
    return () => clearTimeout(timer);
  }, [searchInput]);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const directory = useStudentDirectoryFilters({
    advisors: [], majors: [], semesters: [], academicStandings: [], blockingSteps: [],
    workflowStatuses: [], advisingReasons: [], pendingRequestTypes: [],
    accountStatuses: [{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }],
  });
  const [selectedStudentId, setSelectedStudentId] = useNavigationState(null);
  const returnPosition = useRef(null);
  const { query: filterQuery, activeCount: activeFilterCount } = directory;
  const hasFilters = activeFilterCount > 0;
  // Quick filter (req 52): the Advisor filter's "My assigned students" choice, one click away.
  const advisorFilter = directory.values.advisor || [];
  const myStudentsOnly = advisorFilter.length === 1 && advisorFilter[0] === 'me';

  useEffect(() => {
    if (selectedStudentId || !returnPosition.current) return;
    const position = returnPosition.current;
    const frame = requestAnimationFrame(() => {
      window.scrollTo(0, position.scroll);
      document.getElementById(`student-record-${position.id}`)?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [selectedStudentId]);

  function clearAll() {
    setSearchInput('');
    setSearch('');
    directory.clear();
    setRefresh((value) => value + 1);
  }

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setLoading(true);
      setError('');
      try {
        const params = new URLSearchParams(filterQuery);
        if (search) params.set('search', search);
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
          directory.setOptions(optionResult);
        }
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure.message);
      } finally {
        if (!controller.signal.aborted) { setLoading(false); setHasLoaded(true); }
      }
    }
    load();
    return () => controller.abort();
  }, [refresh, search, filterQuery]);

  if (selectedStudentId) return <AdvisingStudentDetails studentId={selectedStudentId}
    onBack={() => setSelectedStudentId(null)} onSessionExpired={onSessionExpired} />;

  return (
    <section className="student-directory advising-students-page" aria-labelledby="advising-students-title">
      <div className="advising-directory-heading">
        <div>
          <h1 id="advising-students-title">Student directory</h1>
        </div>
        <div className="advising-directory-actions">
          <Button variant="quiet" type="button" disabled={loading} onClick={() => setRefresh((value) => value + 1)}>Refresh list</Button>
          <Button variant="quiet" type="button" onClick={onBack}>Back to overview</Button>
        </div>
      </div>
      <form className="student-directory-filters" role="search" onSubmit={(event) => event.preventDefault()}>
        <input aria-label="Search advising students" id="advising-student-search" type="search" maxLength={200} value={searchInput}
          placeholder="Search by name, email or student ID" onChange={(event) => {
              setSearchInput(event.target.value);
            }} />
        <Button
          type="button"
          className="directory-quick-filter"
          aria-pressed={myStudentsOnly}
          onClick={() => directory.change('advisor', myStudentsOnly ? [] : ['me'])}
        >
          <UserCheck size={17} aria-hidden="true" />
          My students
        </Button>
        <Button
          type="button"
          aria-label={`Filters${activeFilterCount ? `, ${activeFilterCount} active` : ''}`}
          aria-expanded={filtersOpen}
          aria-controls="advising-student-filter-menu"
          onClick={() => setFiltersOpen((open) => !open)}
        >
          <Filter size={17} aria-hidden="true" />
          Filters{activeFilterCount ? ` (${activeFilterCount})` : ''}
        </Button>
        <Button variant="quiet" type="button" disabled={!searchInput && !search && !activeFilterCount} onClick={clearAll}>Clear all</Button>
      </form>
      {filtersOpen && (
        <div className="student-directory-filter-menu" id="advising-student-filter-menu" hidden={!filtersOpen}>
          <p className="filter-menu-heading">Filter advising students</p>
          <StudentDirectoryFilters directory={directory} idPrefix="advising-filter" />
          {activeFilterCount > 0 && <Button variant="quiet" type="button" onClick={directory.clear}>Clear filters</Button>}
        </div>
      )}
      {firstLoad ? <LoadingState label="Loading advising students" /> : error ? (
        <div role="alert" className="advising-directory-error">
          <p>{error}</p>
          <Button type="button" onClick={() => setRefresh((value) => value + 1)}>Try again</Button>
        </div>
      ) : (
        <>
          <p role="status">{students.length} {myStudentsOnly ? 'assigned' : 'advising'} {students.length === 1 ? 'student' : 'students'}{search ? ` matching “${search}”` : ''}{hasFilters ? ' with the applied filters' : ''}</p>
          {students.length === 0 ? <p>{search || hasFilters ? 'No advising students match this search and filter combination. Adjust your selections or clear all search and filters.' : 'No advising students are available yet.'}</p> : (
            <StudentRegister students={students} onOpen={(id) => {
              returnPosition.current = { id, scroll: window.scrollY };
              setSelectedStudentId(id);
            }} />
          )}
        </>
      )}
    </section>
  );
}
