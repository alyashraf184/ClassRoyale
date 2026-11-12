import { useEffect, useRef, useState } from 'react';
import '../advising/advising.css';
import './academic.css';
import Dropdown from '../components/Dropdown.jsx';
import LoadingState from '../components/LoadingState.jsx';

export default function EligibleOtherCoursesPanel({ studentId, onBack, onSessionExpired, backLabel = 'Back' }) {
  const [terms, setTerms] = useState([]);
  const [selection, setSelection] = useState({ studentId, termId: '' });
  const selectedTermId = selection.studentId === studentId ? selection.termId : '';
  const [termList, setTermList] = useState(null);
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const heading = useRef(null);

  useEffect(() => { if (onBack) heading.current?.focus(); }, [studentId]);
  useEffect(() => {
    const controller = new AbortController();
    const base = `/api/eligible-other-courses/students/${encodeURIComponent(studentId)}/terms`;
    async function load() {
      setLoading(true);
      setError('');
      setDetail(null);
      setTerms([]);
      setTermList(null);
      try {
        const listResponse = await fetch(base, { credentials: 'include', signal: controller.signal });
        if (listResponse.status === 401) { onSessionExpired(); return; }
        const list = await listResponse.json();
        if (!listResponse.ok) throw new Error(list.error || 'Unable to load eligible courses.');
        const termId = list.terms.some((term) => String(term.id) === String(selectedTermId))
          ? selectedTermId
          : list.terms[0]?.id;
        let loaded = null;
        if (termId) {
          const response = await fetch(`${base}/${encodeURIComponent(termId)}`, { credentials: 'include', signal: controller.signal });
          if (response.status === 401) { onSessionExpired(); return; }
          loaded = await response.json();
          if (!response.ok) throw new Error(loaded.error || 'Unable to load eligible courses.');
        }
        if (!controller.signal.aborted) {
          setTermList(list);
          setTerms(list.terms);
          setDetail(loaded);
        }
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure.message);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    load();
    return () => controller.abort();
  }, [studentId, selectedTermId, refresh]);

  const student = detail?.student || termList?.student;
  return (
    <section className="advising-students-page academic-history-page" aria-labelledby="eligible-other-courses-title">
      <div className="advising-directory-heading">
        <div>
          <p className="eyebrow">OTHER ELIGIBLE COURSES</p>
          <h1 id="eligible-other-courses-title" tabIndex={-1} ref={heading}>{student?.fullName || 'Eligible courses'}</h1>
          {student && <p className="advising-directory-intro">{[student.studentId || 'Student ID not provided', student.major || 'Major not provided', student.currentSemester ? `Semester ${student.currentSemester}` : 'Semester not recorded'].join(' · ')}</p>}
        </div>
        <div className="advising-directory-actions">
          <button className="text-button" type="button" disabled={loading} onClick={() => setRefresh((value) => value + 1)}>Refresh</button>
          {onBack && <button className="text-button" type="button" onClick={onBack}>{backLabel}</button>}
        </div>
      </div>
      <p className="mandatory-rule">Only published offerings for the student's major, current semester and term season are considered. Passed courses and courses with unmet prerequisites are excluded.</p>
      {!loading && termList?.availabilityMessage && <p role="status">{termList.availabilityMessage}</p>}
      {!loading && terms.length > 0 && <div className="advising-search-field preferences-term-picker">
        <label htmlFor="eligible-other-courses-term">Term</label>
        <Dropdown id="eligible-other-courses-term" value={detail?.term.id || selectedTermId} disabled={loading} onChange={(event) => setSelection({ studentId, termId: event.target.value })}>
          {terms.map((term) => <option key={term.id} value={term.id}>{term.name}</option>)}
        </Dropdown>
      </div>}
      {loading ? <LoadingState label="Loading eligible courses" /> : error ? <div role="alert" className="advising-directory-error">
        <p>{error}</p><button className="text-button" type="button" onClick={() => setRefresh((value) => value + 1)}>Try again</button>
      </div> : !terms.length ? <p>No published course offerings are available for this student's major and semester.</p> : detail && <section className="advising-detail-section" aria-labelledby="eligible-other-courses-term-heading">
        <h2 id="eligible-other-courses-term-heading">{detail.term.name}</h2>
        {detail.courses.length ? <div className="advising-directory-table-wrap" role="region" aria-label="Other eligible courses" tabIndex={0}>
          <table className="advising-directory-table">
            <caption className="advising-directory-caption">Other courses the student may take in {detail.term.name}</caption>
            <thead><tr>{['Course code', 'Course name', 'Credit hours', 'Recommended semester', 'Prerequisites'].map((label) => <th scope="col" key={label}>{label}</th>)}</tr></thead>
            <tbody>{detail.courses.map((course) => <tr key={course.code}>
              <th scope="row">{course.code}</th><td>{course.name}</td><td>{course.creditHours}</td><td>{course.recommendedSemester ?? 'Not recorded'}</td>
              <td>{course.prerequisites.length ? course.prerequisites.map((prerequisite) => <span key={prerequisite.code} className="academic-prerequisite is-passed">{prerequisite.code} (met)</span>) : 'None'}</td>
            </tr>)}</tbody>
          </table>
        </div> : <p>No other courses are eligible to take in this term.</p>}
      </section>}
    </section>
  );
}
