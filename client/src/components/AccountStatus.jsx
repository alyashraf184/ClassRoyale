// Account state as a sticker: green "Active", red "Inactive" (records.css).
export default function AccountStatus({ active }) {
  return (
    <span className={`account-status ${active ? 'is-active' : 'is-inactive'}`}>
      {active ? 'Active' : 'Inactive'}
    </span>
  );
}
