import { useEffect, useState } from 'react';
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

  function submitSearch(event) {
    event.preventDefault();
    setSearch(searchInput.trim());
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
        const response = await fetch(`/api/advising-students?${params}`, { credentials: 'include', signal: controller.signal });
        if (response.status === 401) { onSessionExpired(); return; }
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Unable to load advising students.');
        if (!controller.signal.aborted) setStudents(result.students);
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure.message);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    load();
    return () => controller.abort();
  }, [refresh, search]);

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
        <button className="advising-search-button" type="submit">Search</button>
        <button className="text-button" type="button" disabled={!searchInput && !search} onClick={clearSearch}>Clear search</button>
      </form>
      {loading ? <p role="status">Loading advising students…</p> : error ? (
        <div role="alert" className="advising-directory-error">
          <p>{error}</p>
          <button className="text-button" type="button" onClick={() => setRefresh((value) => value + 1)}>Try again</button>
        </div>
      ) : (
        <>
          <p role="status">{students.length} advising {students.length === 1 ? 'student' : 'students'}{search ? ` matching “${search}”` : ''}</p>
          {students.length === 0 ? <p>{search ? 'No advising students match this search. Try another name, student ID or email, or clear the search.' : 'No advising students are available yet.'}</p> : (
            <div className="advising-directory-table-wrap" role="region" aria-label="Advising student list" tabIndex={0}>
              <table className="advising-directory-table">
                <caption className="advising-directory-caption">{search ? 'Advising student search results' : 'All advising students'}</caption>
                <thead><tr>
                  <th scope="col">Full name</th><th scope="col">GUC email</th><th scope="col">Student ID</th>
                  <th scope="col">Major</th><th scope="col">Semester</th><th scope="col">Assigned advisor</th>
                  <th scope="col">Workflow status</th><th scope="col">Blocking step</th><th scope="col">Last updated</th>
                </tr></thead>
                <tbody>{students.map((student) => <tr key={student.id}>
                  <th scope="row">{student.fullName}</th><td>{student.email}</td><td>{student.studentId || 'Not provided'}</td>
                  <td>{student.major || 'Not provided'}</td><td>{student.currentSemester || 'Not provided'}</td>
                  <td>{student.assignedAdvisor ? <><span>{student.assignedAdvisor.fullName}</span><br /><span className="advising-advisor-email">{student.assignedAdvisor.email}</span></> : 'Not assigned'}</td>
                  <td>{student.workflowStatus || 'Not available'}</td><td>{student.blockingStep || 'None recorded'}</td>
                  <td>{student.lastUpdated ? <time dateTime={student.lastUpdated}>{updateTime(student.lastUpdated)}</time> : 'Not available'}</td>
                </tr>)}</tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}
