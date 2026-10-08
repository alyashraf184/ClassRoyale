import { useEffect, useRef, useState } from 'react';
import '../advising/advising.css';
import './academic.css';

function ResultsTable({ label, results }) {
  return (
    <div className="advising-directory-table-wrap" role="region" aria-label={label} tabIndex={0}>
      <table className="advising-directory-table">
        <caption className="advising-directory-caption">{label}</caption>
        <thead><tr>{['Course code', 'Course name', 'Credit hours', 'Grade', 'Result'].map((column) => <th scope="col" key={column}>{column}</th>)}</tr></thead>
        <tbody>{results.map((result, index) => <tr key={`${result.courseCode}-${index}`}>
          <th scope="row">{result.courseCode}</th><td>{result.courseName}</td><td>{result.creditHours}</td><td>{result.grade}</td>
          <td><span className={`status-badge ${result.passed ? 'is-passed' : 'is-failed'}`}>{result.passed ? 'Passed' : 'Failed'}</span></td>
        </tr>)}</tbody>
      </table>
    </div>
  );
}

function Totals({ totals }) {
  return (
    <dl className="academic-summary transcript-totals">
      <div><dt>Credit hours attempted</dt><dd>{totals.attemptedHours}</dd></div>
      <div><dt>Credit hours earned</dt><dd>{totals.earnedHours}</dd></div>
      <div><dt>GPA</dt><dd>{totals.gpa == null ? 'Not available' : totals.gpa.toFixed(2)}</dd></div>
    </dl>
  );
}

export default function TranscriptView({ baseEndpoint, onBack, onSessionExpired }) {
  const [years, setYears] = useState([]);
  // Empty means "the most recent attended year".
  const [selectedYear, setSelectedYear] = useState('');
  const [transcript, setTranscript] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const heading = useRef(null);

  useEffect(() => { heading.current?.focus(); }, [baseEndpoint]);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setLoading(true);
      setError('');
      try {
        const listResponse = await fetch(baseEndpoint, { credentials: 'include', signal: controller.signal });
        if (listResponse.status === 401) { onSessionExpired(); return; }
        const list = await listResponse.json();
        if (!listResponse.ok) throw new Error(list.error || 'Unable to load transcripts.');
        const year = list.years.includes(selectedYear) ? selectedYear : list.years[0];
        let loaded = null;
        if (year) {
          const response = await fetch(`${baseEndpoint}/${encodeURIComponent(year)}`, { credentials: 'include', signal: controller.signal });
          if (response.status === 401) { onSessionExpired(); return; }
          const result = await response.json();
          if (!response.ok) throw new Error(result.error || 'Unable to load this transcript.');
          loaded = result.transcript;
        }
        if (!controller.signal.aborted) {
          setYears(list.years);
          setTranscript(loaded);
        }
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure.message);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    load();
    return () => controller.abort();
  }, [baseEndpoint, selectedYear, refresh]);

  const student = transcript?.student;
  return (
    <section className="advising-students-page academic-history-page transcript-page" aria-labelledby="transcript-title">
      <div className="advising-directory-heading">
        <div>
          <p className="eyebrow">TRANSCRIPT</p>
          <h1 id="transcript-title" tabIndex={-1} ref={heading}>{student?.fullName || 'Transcript'}</h1>
          {transcript && <p className="advising-directory-intro">{[student.studentId || 'Student ID not provided', student.major || 'Major not provided', `Academic year ${transcript.academicYear}`].join(' · ')}</p>}
        </div>
        <div className="advising-directory-actions no-print">
          <button className="text-button" type="button" disabled={loading} onClick={() => setRefresh((value) => value + 1)}>Refresh</button>
          <button className="text-button" type="button" disabled={loading || !transcript} onClick={() => window.print()}>Download / print</button>
          <button className="text-button" type="button" onClick={onBack}>Back to academic history</button>
        </div>
      </div>
      {years.length > 0 && <div className="advising-search-field transcript-year-picker no-print">
        <label htmlFor="transcript-academic-year">Academic year</label>
        <select id="transcript-academic-year" value={years.includes(selectedYear) ? selectedYear : years[0]} disabled={loading} onChange={(event) => setSelectedYear(event.target.value)}>
          {years.map((year) => <option key={year} value={year}>{year}</option>)}
        </select>
      </div>}
      {loading ? <p role="status">Loading transcript…</p> : error ? <div role="alert" className="advising-directory-error">
        <p>{error}</p><button className="text-button no-print" type="button" onClick={() => setRefresh((value) => value + 1)}>Try again</button>
      </div> : !transcript ? <p>No transcripts available yet.</p> : <>
        {transcript.seasons.map((season) => <section className="advising-detail-section" key={season.season} aria-labelledby={`transcript-${season.season}-heading`}>
          <h2 id={`transcript-${season.season}-heading`}>{season.termName}</h2>
          {season.regular.length ? <ResultsTable label={`${season.termName} results`} results={season.regular} /> : <p>No regular exam results are recorded for this term.</p>}
          {season.firstMakeup && <>
            <h3 className="transcript-makeup-heading">First makeup</h3>
            <ResultsTable label={`${season.termName} first makeup results`} results={season.firstMakeup} />
          </>}
          {season.secondMakeup && <>
            <h3 className="transcript-makeup-heading">Second makeup</h3>
            <ResultsTable label={`${season.termName} second makeup results`} results={season.secondMakeup} />
          </>}
          <Totals totals={season.totals} />
        </section>)}
        <section className="advising-detail-section" aria-labelledby="transcript-year-heading">
          <h2 id="transcript-year-heading">Academic year {transcript.academicYear} totals</h2>
          <Totals totals={transcript.totals} />
        </section>
      </>}
    </section>
  );
}
