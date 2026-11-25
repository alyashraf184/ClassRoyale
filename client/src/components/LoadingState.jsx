// The page-turning book in the current theme's colours, as transparent animated PNGs so it sits on
// any background; a still frame when the user prefers reduced motion. Both variants are rendered
// and theme.css shows the one matching data-theme.
const LOADERS = [
  ['light', '/classroyale-loader.png', '/classroyale-loader-still.png'],
  ['dark', '/classroyale-loader-dark.png', '/classroyale-loader-dark-still.png'],
];

export default function LoadingState({ label = 'Loading' }) {
  return (
    <div className="loading-state" role="status" aria-live="polite">
      {LOADERS.map(([theme, animated, still]) => (
        <picture key={theme} className={`loader-${theme}`}>
          <source srcSet={still} media="(prefers-reduced-motion: reduce)" />
          <img src={animated} alt="" aria-hidden="true" width="72" height="72" />
        </picture>
      ))}
      <span>{label}…</span>
    </div>
  );
}
