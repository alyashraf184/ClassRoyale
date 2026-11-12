import Dropdown from '../components/Dropdown.jsx';
import { useEffect, useRef, useState } from 'react';
import '../advising/advising.css';
import './academic.css';
import LoadingState from '../components/LoadingState.jsx';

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
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState('');

  // Requirement 56: the server renders the displayed transcript as a PDF.
  async function downloadPdf() {
    const year = transcript.academicYear;
    setDownloading(true);
    setDownloadError('');
    try {
      const response = await fetch(`${baseEndpoint}/${encodeURIComponent(year)}/pdf`, { credentials: 'include' });
      if (response.status === 401) { onSessionExpired(); return; }
      if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        throw new Error(result.error || 'Unable to download this transcript.');
      }
      const filename = /filename="([^"]+)"/.exec(response.headers.get('Content-Disposition') || '')?.[1] || `transcript-${year}.pdf`;
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (failure) {
      setDownloadError(failure.message);
    } finally {
      setDownloading(false);
    }
  }

  useEffect(() => { heading.current?.focus(); }, [baseEndpoint]);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setLoading(true);
      setError('');
      setTranscript(null);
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
          <button className="text-button" type="button" disabled={loading || Boolean(error) || !transcript} onClick={() => window.print()}>Print</button>
          <button className="text-button" type="button" onClick={onBack}>Back to academic history</button>
        </div>
      </div>
      {years.length > 0 && <div className="transcript-toolbar no-print">
        <div className="advising-search-field transcript-year-picker">
          <label htmlFor="transcript-academic-year">Academic year</label>
          <Dropdown id="transcript-academic-year" value={years.includes(selectedYear) ? selectedYear : years[0]} disabled={loading} onChange={(event) => { setDownloadError(''); setSelectedYear(event.target.value); }}>
            {years.map((year) => <option key={year} value={year}>{year}</option>)}
          </Dropdown>
        </div>
        <button className="advising-search-button" type="button" disabled={loading || downloading || Boolean(error) || !transcript} onClick={downloadPdf}>{downloading ? 'Preparing PDF…' : 'Download PDF'}</button>
        {downloadError && <p className="advising-directory-error transcript-download-error" role="alert">{downloadError}</p>}
      </div>}
      {loading ? <LoadingState label="Loading transcript" /> : error ? <div role="alert" className="advising-directory-error">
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
