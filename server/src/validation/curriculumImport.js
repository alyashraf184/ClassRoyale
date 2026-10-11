// The reference curriculum uses section headings and an unnamed course-number column.
export function isCurriculumHeader(fields) {
  return fields[0]?.trim().toLowerCase() === 'course code'
    && fields[6]?.trim().toLowerCase() === 'total hours';
}

export function curriculumRecords(records) {
  const output = [{ line: 1, fields: ['code', 'name', 'credit_hours', 'course_type',
    'faculty_major', 'recommended_semester', 'offering_seasons', 'prerequisites'] }];
  let semester = '';
  let faculty = 'MET';
  let language = false;
  for (const { line, fields } of records) {
    const cells = fields.map((cell) => cell.trim());
    const heading = cells[0] || cells[2] || '';
    const term = heading.match(/^(\d+)(?:st|nd|rd|th)\s+Semester$/i);
    if (term) {
      semester = term[1];
      faculty = 'MET';
      language = false;
      continue;
    }
    if (isCurriculumHeader(cells)) continue;
    if (/^Note that /i.test(heading)) continue;
    const major = heading.match(/^For (CSEN|DMET) Major:?$/i);
    if (major) {
      faculty = major[1].toUpperCase() === 'DMET' ? 'DMET' : 'MET';
      continue;
    }
    if (/^(English|German) courses\b/i.test(heading)) {
      semester = '1';
      faculty = 'MET';
      language = true;
      continue;
    }
    // Keep malformed course rows so that normal validation reports them, rather than silently dropping them.
    const prerequisites = cells.slice(7, 10).filter((cell) => cell && !/^x$/i.test(cell));
    const credits = language ? cells[3]?.replace(/\s*hours?$/i, '') : cells[6];
    output.push({ line, fields: [
      `${cells[0] || ''} ${cells[1] || ''}`.trim(), cells[2] || '', credits || '',
      language || /^HUMA$/i.test(cells[0]) ? 'huma' : /^Elective/i.test(cells[2]) ? 'elective' : 'core',
      faculty, semester, language ? 'Winter;Spring;Summer' : Number(semester) % 2 ? 'Winter' : 'Spring',
      prerequisites.join(';'),
    ] });
  }
  return output;
}
