// Student profiles store the semester as text such as "Semester 5" (the format the server parses),
// but older records may hold just "5". Label it once, never "Semester Semester 5".
export function semesterLabel(value) {
  if (value == null || value === '') return '';
  const text = String(value).trim();
  return /^semester\b/i.test(text) ? text : `Semester ${text}`;
}
