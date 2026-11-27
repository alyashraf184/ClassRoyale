// A student's credit-hour allowance: the hours they may take as the headline, then why.
// `allowance` is the server's calculateCreditHourAllowance() result.
export default function CreditHourAllowance({ allowance }) {
  if (!allowance || allowance.standardHours == null) {
    return <span className="allowance-note">Not available for this semester</span>;
  }
  const { allowedHours, standardHours, isProbation } = allowance;
  if (allowedHours == null) {
    return <>
      <strong className="allowance-hours">{standardHours} credit hours</strong>
      <span className="allowance-note">Standard allowance · GPA unavailable, so probation can’t be checked</span>
    </>;
  }
  return <>
    <strong className="allowance-hours">{allowedHours} credit hours</strong>
    <span className="allowance-note">
      {isProbation
        ? `Reduced from ${standardHours} for probation · no extra hours allowed`
        : 'Standard allowance for this semester'}
    </span>
  </>;
}
