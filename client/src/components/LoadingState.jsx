export default function LoadingState({ label = 'Loading' }) {
  return (
    <div className="loading-state" role="status" aria-live="polite">
      <img src="/classroyale-loader-placeholder.gif" alt="" aria-hidden="true" />
      <span>{label}…</span>
    </div>
  );
}
