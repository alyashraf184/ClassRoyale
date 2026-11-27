// A student's major as a small pill: CSEN in plum, DMET in olive (records.css). Unknown or
// missing majors fall back to plain text so the badge never shows something misleading.
const KNOWN = ['CSEN', 'DMET'];

export default function MajorBadge({ major, fallback = 'Not provided' }) {
  const value = typeof major === 'string' ? major.trim().toUpperCase() : '';
  if (!value) return <>{fallback}</>;
  if (!KNOWN.includes(value)) return <>{major}</>;
  return <span className={`major-badge major-badge-${value.toLowerCase()}`}>{value}</span>;
}
