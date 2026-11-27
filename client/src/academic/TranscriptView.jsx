import Button from '../components/Button.jsx';
import Dropdown from '../components/Dropdown.jsx';
import { useEffect, useRef, useState } from 'react';
import '../advising/advising.css';
import './academic.css';
import LoadingState from '../components/LoadingState.jsx';
import { fetchTranscriptPdf } from './transcriptDownload.js';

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
  const [selectedSeason, setSelectedSeason] = useState('');
  const [transcript, setTranscript] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const heading = useRef(null);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState('');
  const activeDownload = useRef(null);
  const semester = transcript?.seasons.find((season) => season.season === selectedSeason);

  // Requirement 56: the server renders the displayed transcript as a PDF.
  async function downloadPdf() {
    if (!transcript || loading || activeDownload.current || error) return;
    const year = transcript.academicYear;
    const controller = new AbortController();
    activeDownload.current = controller;
    setDownloading(true);
    setDownloadError('');
    try {
      const result = await fetchTranscriptPdf(baseEndpoint, year, { season: semester?.season, signal: controller.signal });
      if (controller.signal.aborted) return;
      if (!result) { onSessionExpired(); return; }
      const url = URL.createObjectURL(result.blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = result.filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      // Allow the browser to start reading the download before releasing its URL.
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (failure) {
      if (!controller.signal.aborted) setDownloadError(failure.message);
    } finally {
      if (activeDownload.current === controller) {
        activeDownload.current = null;
        setDownloading(false);
      }
    }
  }

  useEffect(() => { heading.current?.focus(); }, [baseEndpoint]);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setLoading(true);
      setDownloading(false);
      setDownloadError('');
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
    return () => {
      controller.abort();
      activeDownload.current?.abort();
      activeDownload.current = null;
    };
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
          <Button variant="quiet" type="button" disabled={loading || downloading} onClick={() => setRefresh((value) => value + 1)}>Refresh</Button>
          <Button variant="quiet" type="button" onClick={onBack}>Back to academic history</Button>
        </div>
      </div>
      {years.length > 0 && <div className="transcript-toolbar no-print">
        <div className="advising-search-field transcript-year-picker">
          <label htmlFor="transcript-academic-year">Academic year</label>
          <Dropdown id="transcript-academic-year" value={years.includes(selectedYear) ? selectedYear : years[0]} disabled={loading || downloading} onChange={(event) => { setSelectedSeason(''); setSelectedYear(event.target.value); }}>
            {years.map((year) => <option key={year} value={year}>{year}</option>)}
          </Dropdown>
        </div>
        {transcript && <div className="advising-search-field transcript-year-picker">
          <label htmlFor="transcript-semester">Semester</label>
          <Dropdown id="transcript-semester" value={semester?.season || ''} disabled={downloading} onChange={(event) => { setDownloadError(''); setSelectedSeason(event.target.value); }}>
            <option value="">Full academic year</option>
            {transcript.seasons.map((season) => <option key={season.season} value={season.season}>{season.termName}</option>)}
          </Dropdown>
        </div>}
        <Button variant="primary" type="button" disabled={loading || downloading || Boolean(error) || !transcript} onClick={downloadPdf}>{downloading ? 'Preparing PDF…' : 'Download PDF'}</Button>
        {downloadError && <p className="advising-directory-error transcript-download-error" role="alert">{downloadError}</p>}
      </div>}
      {loading ? <LoadingState label="Loading transcript" /> : error ? <div role="alert" className="advising-directory-error">
        <p>{error}</p><Button className="no-print" type="button" onClick={() => setRefresh((value) => value + 1)}>Try again</Button>
      </div> : !transcript ? <p>No transcripts available yet.</p> : <>
        {(semester ? [semester] : transcript.seasons).map((season) => <section className="advising-detail-section" key={season.season} aria-labelledby={`transcript-${season.season}-heading`}>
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
        {!semester && <section className="advising-detail-section" aria-labelledby="transcript-year-heading">
          <h2 id="transcript-year-heading">Academic year {transcript.academicYear} totals</h2>
          <Totals totals={transcript.totals} />
        </section>}
      </>}
    </section>
  );
}
