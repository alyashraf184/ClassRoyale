export default function DraftCreditSummary({ selected, allowed, extra, remaining }) {
  return (
    <div className="schedule-summary" role="status" aria-label="Draft credit hours">
      <div><span>Selected credit hours</span><strong>{selected}</strong></div>
      <div><span>Allowed credit hours</span><strong>{allowed ?? 'Not available'}</strong></div>
      <div><span>Approved extra hours in this selection</span><strong>{extra}</strong></div>
      <div><span>Remaining credit hours</span><strong>{remaining ?? 'Not available'}</strong></div>
    </div>
  );
}
