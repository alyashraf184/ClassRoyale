import { useState } from 'react';

const COLUMNS = [
  ['code', 'Course code, e.g. CSEN 102', true],
  ['name', 'Course name', true],
  ['credit_hours', 'Credit hours (0.5 to 12)', true],
  ['course_type', 'core, elective or huma', true],
  ['faculty_major', 'MET or DMET', true],
  ['recommended_semester', 'Whole number 1 to 10', true],
  ['offering_seasons', 'Winter, Spring and/or Summer, separated by ; (e.g. Winter;Spring)', true],
  ['prerequisites', 'Course codes separated by ; (can be empty)', true],
  ['lecture_hours', 'Whole number, defaults to 0', false],
  ['tutorial_hours', 'Whole number, defaults to 0', false],
  ['lab_hours', 'Whole number, defaults to 0', false],
];

const TEMPLATE = `${COLUMNS.map(([name]) => name).join(',')}
CSEN 102,Introduction to Computer Science,6,core,MET,1,Winter,,2,2,2
CSEN 202,Introduction to Computer Programming,6,core,MET,2,Winter;Spring;Summer,CSEN 102,2,2,2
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
  const [isImporting, setIsImporting] = useState(false);
  const [message, setMessage] = useState('');
  const [errors, setErrors] = useState([]);

  function chooseFile(event) {
    setFile(event.target.files[0] ?? null);
    setMessage('');
    setErrors([]);
  }

  async function handleImport(event) {
    event.preventDefault();
    if (!file) {
      setMessage('Choose a CSV file first.');
      return;
    }
    setIsImporting(true);
    setMessage('');
    setErrors([]);
    try {
      const response = await fetch('/api/courses/import', {
        method: 'POST',
        headers: { 'Content-Type': 'text/csv' },
        credentials: 'include',
        body: await file.text(),
      });
      if (response.status === 401) return onSessionExpired();
      const result = await response.json();
      if (!response.ok) {
        setMessage(result.error ?? 'The file could not be imported.');
        setErrors(result.errors ?? []);
        return;
      }
      onImported(`Imported ${result.imported} courses: ${result.created} created, ${result.updated} updated.`);
    } catch {
      setMessage('The file could not be read or the server is unavailable. Please try again.');
    } finally {
      setIsImporting(false);
    }
  }

  return (
    <div className="admin-panel">
      <div className="admin-panel-heading">
        <h2>Import courses from CSV</h2>
        <button className="text-button" type="button" onClick={onCancel}>
          Cancel and go back to courses
        </button>
      </div>

      <p className="import-intro">
        Each row is one course. New course codes are created and existing codes are updated, so nothing is
        duplicated. If any row is invalid, nothing is imported until the file is corrected.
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

      <form className="admin-form import-form" onSubmit={handleImport}>
        <div className="admin-field">
          <label htmlFor="course-csv">CSV file</label>
          <input id="course-csv" type="file" accept=".csv,text/csv" onChange={chooseFile} />
        </div>
        <div className="admin-form-actions">
          <button className="submit-button" type="submit" disabled={isImporting}>
            {isImporting ? 'Importing…' : 'Import courses'}
          </button>
          <button className="text-button" type="button" onClick={downloadTemplate}>
            Download a CSV template
          </button>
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
