import Button from '../components/Button.jsx';
import { withReason } from '../utils/apiErrors.js';
import { useConfirm } from '../components/ConfirmDialog.jsx';
import { FileUp } from 'lucide-react';
import { useState } from 'react';

const COLUMNS = [
  ['code', 'Course code, e.g. CSEN 102', true],
  ['name', 'Course name', true],
  ['credit_hours', 'Whole number from 2 to 12, including odd values', true],
  ['course_type', 'core, elective or huma', true],
  ['faculty_major', 'Owning department: CSEN or DMET', true],
  ['recommended_semester', 'Whole number 1 to 10', true],
  ['offering_seasons', 'Winter, Spring and/or Summer, separated by ; (e.g. Winter;Spring)', true],
  ['prerequisites', 'Course codes separated by ; (can be empty)', true],
  ['majors', 'Optional. Programmes that include the course: CSEN and/or DMET, separated by ; (defaults to faculty_major)', false],
];

const TEMPLATE = `${COLUMNS.map(([name]) => name).join(',')}
CSEN 102,Introduction to Computer Science,6,core,CSEN,1,Winter,,CSEN;DMET
CSEN 202,Introduction to Computer Programming,6,core,CSEN,2,Winter;Spring;Summer,CSEN 102,CSEN;DMET
`;

function downloadTemplate() {
  const url = URL.createObjectURL(new Blob([TEMPLATE], { type: 'text/csv' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'course-import-template.csv';
  link.click();
  URL.revokeObjectURL(url);
}

export default function CourseImport({ onCancel, onImported, onSessionExpired }) {
  const [file, setFile] = useState(null);
  const [confirmDialog, askConfirm] = useConfirm();
  const [isImporting, setIsImporting] = useState(false);
  const [message, setMessage] = useState('');
  const [errors, setErrors] = useState([]);

  function chooseFile(event) {
    setFile(event.target.files[0] ?? null);
    setMessage('');
    setErrors([]);
  }

  function requestImport(event) {
    event.preventDefault();
    if (!file) {
      setMessage('Choose a CSV or XLSX file first.');
      return;
    }
    askConfirm({
      tone: 'caution', icon: FileUp, eyebrow: 'Import courses',
      title: `Import courses from ${file.name}?`,
      details: [['File', file.name], ['Size', `${Math.max(1, Math.round(file.size / 1024))} KB`]],
      effects: [
        ['lost', 'Courses whose code is already in the catalogue are overwritten with the file’s values.'],
        ['note', 'New course codes are added to the catalogue.'],
        ['kept', 'If any row is invalid, nothing is imported and every problem is listed.'],
      ],
      confirmLabel: 'Import courses',
    }, () => handleImport());
  }

  async function handleImport(event) {
    event?.preventDefault();
    if (!file) {
      setMessage('Choose a CSV or XLSX file first.');
      return;
    }
    setIsImporting(true);
    setMessage('');
    setErrors([]);
    try {
      const isWorkbook = /\.xlsx$/i.test(file.name);
      const response = await fetch('/api/courses/import', {
        method: 'POST',
        headers: { 'Content-Type': isWorkbook ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'text/csv' },
        credentials: 'include',
        body: isWorkbook ? await file.arrayBuffer() : await file.text(),
      });
      if (response.status === 401) return onSessionExpired();
      const result = await response.json();
      if (!response.ok) {
        setMessage(result.error ?? 'The file could not be imported.');
        setErrors(result.errors ?? []);
        return;
      }
      onImported(`Imported ${result.imported} courses: ${result.created} created, ${result.updated} updated.`);
    } catch (failure) {
      setMessage(withReason('The file could not be imported', failure));
    } finally {
      setIsImporting(false);
    }
  }

  return (
    <div className="admin-panel">
      {confirmDialog}
      <div className="admin-panel-heading">
        <h2>Import courses from CSV or Excel</h2>
        <Button variant="quiet" type="button" onClick={onCancel}>
          Cancel and go back to courses
        </Button>
      </div>

      <p className="import-intro">
        Each row is one course. New course codes are created and existing codes are updated, so nothing is
        duplicated. If any row is invalid, nothing is imported until the file is corrected.
      </p>
      <p className="import-intro">
        You can upload the MET and DMET Curriculum sheet directly as XLSX, or export it as CSV.
        Split course codes, semester headings, Total Hours and Prerequisite 1–3 are supported;
        X means no prerequisite. Semester headings determine the recommended semester and
        Winter (odd semester) or Spring (even semester). DMET-coded courses belong to the DMET
        department and all others to CSEN; common sections are included in both programmes, and
        CSEN or DMET sections only in that major's programme. Courses default to core, with HUMA and language
        courses using huma. Language courses default to semester 1 and all seasons.
        Use the flat template below to specify other values. Placeholder codes, duplicate courses
        and invalid totals must be corrected before importing.
      </p>

      <div className="admin-table-wrap import-columns">
        <table className="admin-table">
          <thead>
            <tr><th>Column</th><th>Contents</th><th>Required</th></tr>
          </thead>
          <tbody>
            {COLUMNS.map(([name, description, required]) => (
              <tr key={name}>
                <th scope="row">{name}</th>
                <td>{description}</td>
                <td>{required ? 'Yes' : 'Optional'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <form className="admin-form import-form" onSubmit={requestImport}>
        <div className="admin-field">
          <label htmlFor="course-csv">CSV or XLSX file</label>
          <input id="course-csv" type="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={chooseFile} />
        </div>
        <div className="admin-form-actions">
          <Button variant="primary" type="submit" disabled={isImporting}>
            {isImporting ? 'Importing…' : 'Import courses'}
          </Button>
          <Button variant="quiet" type="button" onClick={downloadTemplate}>
            Download a CSV template
          </Button>
        </div>
      </form>

      {message && <p className="form-error" role="alert">{message}</p>}
      {errors.length > 0 && (
        <div className="admin-table-wrap import-errors">
          <table className="admin-table">
            <thead>
              <tr><th>Row</th><th>Course</th><th>Column</th><th>Problem</th></tr>
            </thead>
            <tbody>
              {errors.map((error, index) => (
                <tr key={index}>
                  <td>{error.row ?? '—'}</td>
                  <td>{error.code || '—'}</td>
                  <td>{error.column || '—'}</td>
                  <td className="wrap-cell">{error.message}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
