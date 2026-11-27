// Bachelor project eligibility: a badge for the decision, the reason, then the courses behind it.
// `eligibility` is the server's calculateBachelorProjectEligibility() result.
const SHOWN_CODES = 4;

function codeList(codes) {
  const shown = codes.slice(0, SHOWN_CODES).join(', ');
  return codes.length > SHOWN_CODES ? `${shown} +${codes.length - SHOWN_CODES} more` : shown;
}

export default function BachelorProjectEligibility({ eligibility }) {
  if (!eligibility || eligibility.eligible == null) {
    return <span className="allowance-note">{eligibility?.reason || 'Not available'}</span>;
  }
  const details = [
    ['Failed (semesters 1–6)', eligibility.failedCourseCodes],
    ['Not yet taken', eligibility.incompleteCourseCodes],
    ['English or RPW still needed', eligibility.missingEnglishCourseCodes],
  ].filter(([, codes]) => codes?.length);
  return <>
    <span className={`staff-status staff-status-${eligibility.eligible ? 'positive' : 'negative'}`}>
      {eligibility.eligible ? 'Eligible' : 'Not eligible'}
    </span>
    {eligibility.reason && <span className="allowance-note">{eligibility.reason}</span>}
    {details.map(([label, codes]) => (
      <span key={label} className="allowance-note">{label}: {codeList(codes)}</span>
    ))}
  </>;
}
