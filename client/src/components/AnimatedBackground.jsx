import './animatedBackground.css';

// Decorative slots use the same 160 × 112 rhythm as the calendar grid.
const slots = [
  [16, 128, 128, 80], [176, 352, 128, 80], [16, 576, 128, 192],
  [336, 16, 128, 80], [496, 688, 128, 80], [816, 16, 128, 80],
  [1136, 128, 128, 192], [1296, 352, 128, 80], [1136, 576, 128, 80],
  [976, 800, 128, 80], [1456, 688, 128, 80],
];

export default function AnimatedBackground({ subdued = false }) {
  return (
    <div className={`animated-background${subdued ? ' animated-background-subdued' : ''}`} aria-hidden="true">
      <div className="timetable-glow timetable-glow-teal" />
      <div className="timetable-glow timetable-glow-sage" />
      <svg className="timetable-art" viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice" focusable="false">
        <defs>
          <pattern id="ambient-timetable-grid" width="160" height="112" patternUnits="userSpaceOnUse">
            <path d="M 160 0 H 0 V 112" fill="none" stroke="currentColor" strokeWidth="1" />
          </pattern>
          <radialGradient id="ambient-timetable-fade">
            <stop offset="0%" stopColor="white" stopOpacity="0.08" />
            <stop offset="65%" stopColor="white" stopOpacity="0.65" />
            <stop offset="100%" stopColor="white" />
          </radialGradient>
          <mask id="ambient-timetable-mask">
            <rect width="1600" height="1000" fill="url(#ambient-timetable-fade)" />
          </mask>
        </defs>
        <g mask="url(#ambient-timetable-mask)">
          <rect width="1600" height="1000" fill="url(#ambient-timetable-grid)" className="timetable-grid" />
          {slots.map(([x, y, width, height], index) => (
            <rect key={index} x={x} y={y} width={width} height={height} rx="12"
              className={`timetable-block timetable-block-${index % 3}`}
              style={{ animationDelay: `${-index * 3.7}s`, animationDuration: `${24 + (index % 4) * 4}s` }} />
          ))}
        </g>
      </svg>
    </div>
  );
}
