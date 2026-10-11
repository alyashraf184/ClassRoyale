import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import Dropdown from './components/Dropdown.jsx';
import './style.css';
import './theme.css';
import './admin/admin.css';
function Preview() {
  const [semester, setSemester] = useState('');
  const [semesters, setSemesters] = useState([]);
  const [saved, setSaved] = useState(false);
  const options = <><option value="">All</option>{Array.from({ length: 10 }, (_, i) => <option key={i} value={`Semester ${i + 1}`}>Semester {i + 1}</option>)}</>;
  return <main className="page-shell" style={{padding: 24}}>
    <h2>Dropdown preview</h2>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 24, maxWidth: 700 }}>
      <div><label htmlFor="single">Current semester</label><Dropdown id="single" value={semester} onChange={e => setSemester(e.target.value)}>{options}</Dropdown></div>
      <div><label htmlFor="multi">Filter semesters</label><Dropdown multiple id="multi" value={semesters} onChange={e => setSemesters(e.target.value)}>{options}</Dropdown></div>
    </div>
    <p role="status">Selected filters: {semesters.join(', ') || 'All'}</p>
    <form onSubmit={e => {e.preventDefault(); setSaved(true);}} style={{maxWidth: 320, marginTop: 450}}>
      <label htmlFor="required">Required term</label><Dropdown required id="required" value={semester} onChange={e => setSemester(e.target.value)}><option value="">Select term</option><option value="Winter">Winter</option></Dropdown>
      <button type="submit">Save</button><p>{saved ? 'Saved' : 'Unsaved'}</p>
    </form>
  </main>;
}
createRoot(document.getElementById('root')).render(<Preview />);
