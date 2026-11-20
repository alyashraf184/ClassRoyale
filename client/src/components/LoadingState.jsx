export default function LoadingState({ label = 'Loading' }) {
  return (
    <div className="loading-state" role="status" aria-live="polite">
      {/* The page-turning book; a still frame when the user prefers reduced motion. */}
      <picture>
        <source srcSet="/classroyale-loader-still.png" media="(prefers-reduced-motion: reduce)" />
        <img src="/classroyale-loader.gif" alt="" aria-hidden="true" width="72" height="72" />
      </picture>
      <span>{label}…</span>
    </div>
  );
}
