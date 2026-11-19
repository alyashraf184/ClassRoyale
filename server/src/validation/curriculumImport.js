// The reference curriculum uses section headings and an unnamed course-number column.
export function isCurriculumHeader(fields) {
  return fields[0]?.trim().toLowerCase() === 'course code'
    && fields[6]?.trim().toLowerCase() === 'total hours';
}

// Each row records the owning department (faculty_major: DMET-coded courses belong to DMET,
// everything else to CSEN) and the programmes whose study plan includes it (majors): common
// sections list both majors, "For CSEN/DMET Major" sections list only that major. A course
// listed again for another programme (e.g. DMET 502: semester 5 for DMET, semester 7 for
// CSEN) is merged into its first row with the union of the programmes.
const BOTH_MAJORS = ['CSEN', 'DMET'];

function owningFaculty(code) {
  return /^DMET\b/i.test(code.trim()) ? 'DMET' : 'CSEN';
}

export function curriculumRecords(records) {
  const output = [{ line: 1, fields: ['code', 'name', 'credit_hours', 'course_type',
    'faculty_major', 'recommended_semester', 'offering_seasons', 'prerequisites', 'majors'] }];
  const rowByCode = new Map();
  let semester = '';
  let majors = BOTH_MAJORS;
  let language = false;
  for (const { line, fields } of records) {
    const cells = fields.map((cell) => cell.trim());
    const heading = cells[0] || cells[2] || '';
    const term = heading.match(/^(\d+)(?:st|nd|rd|th)\s+Semester$/i);
    if (term) {
      semester = term[1];
      majors = BOTH_MAJORS;
      language = false;
      continue;
    }
    if (isCurriculumHeader(cells)) continue;
    if (/^Note that /i.test(heading)) continue;
    const major = heading.match(/^For (CSEN|DMET) Major:?$/i);
    if (major) {
      majors = [major[1].toUpperCase()];
      continue;
    }
    if (/^(English|German) courses\b/i.test(heading)) {
      semester = '1';
      majors = BOTH_MAJORS;
      language = true;
      continue;
    }
    // Keep malformed course rows so that normal validation reports them, rather than silently dropping them.
    const prerequisites = cells.slice(7, 10).filter((cell) => cell && !/^x$/i.test(cell));
    const credits = language ? cells[3]?.replace(/\s*hours?$/i, '') : cells[6];
    const code = `${cells[0] || ''} ${cells[1] || ''}`.trim();
    const key = code.toUpperCase().replace(/\s+/g, '');
    const existing = key && !/X{3,}/i.test(key) ? rowByCode.get(key) : null;
    // Only a repeat that adds another programme is merged; a true duplicate row is kept so
    // that validation reports it.
    const existingMajors = existing?.fields[8].split(';') ?? [];
    if (existing && majors.some((item) => !existingMajors.includes(item))) {
      const merged = new Set([...existing.fields[8].split(';'), ...majors]);
      existing.fields[8] = BOTH_MAJORS.filter((item) => merged.has(item)).join(';');
      continue;
    }
    const row = { line, fields: [
      code, cells[2] || '', credits || '',
      language || /^HUMA$/i.test(cells[0]) ? 'huma' : /^Elective/i.test(cells[2]) ? 'elective' : 'core',
      owningFaculty(code), semester, language ? 'Winter;Spring;Summer' : Number(semester) % 2 ? 'Winter' : 'Spring',
      prerequisites.join(';'), majors.join(';'),
    ] };
    if (key) rowByCode.set(key, row);
    output.push(row);
  }
  return output;
}
