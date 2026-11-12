import './animatedBackground.css';

const pathways = [
  'M-80 180C100 180 80 360 240 360S350 140 510 140S680 300 820 300S1050 100 1200 100S1430 260 1680 180',
  'M-80 620C80 620 80 360 240 360S400 620 570 620S650 300 820 300S1020 540 1190 540S1450 400 1680 460',
  'M-80 870C170 870 140 710 330 710S400 620 570 620S760 850 930 850S1020 540 1190 540S1420 760 1680 720',
  'M100 -80C100 100 240 160 240 360S130 580 330 710S390 940 390 1080',
  'M1360 -80C1360 80 1200 0 1200 100S1370 360 1190 540S1300 820 1300 1080',
];
const junctions = [[240, 360], [510, 140], [820, 300], [1200, 100],
  [570, 620], [1190, 540], [330, 710], [930, 850]];

export default function AnimatedBackground({ subdued = false }) {
  return (
    <div className={`animated-background${subdued ? ' animated-background-subdued' : ''}`} aria-hidden="true">
      <svg className="pathways-art" viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice" focusable="false">
        <defs>
          <radialGradient id="pathways-halo">
            <stop offset="0%" stopColor="#276f77" stopOpacity=".22" />
            <stop offset="100%" stopColor="#276f77" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="pathways-fade">
            <stop offset="0%" stopColor="white" stopOpacity=".2" />
            <stop offset="75%" stopColor="white" stopOpacity=".85" />
            <stop offset="100%" stopColor="white" />
          </radialGradient>
          <mask id="pathways-mask">
            <rect width="1600" height="1000" fill="url(#pathways-fade)" />
          </mask>
        </defs>
        <g mask="url(#pathways-mask)">
          {pathways.map((path, index) => (
            <g key={path} className={index % 2 ? 'pathways-sage' : undefined}>
              <path d={path} className="pathways-line" />
              <path d={path} pathLength="1000" className="pathways-traveler"
                style={{ animationDelay: `${-index * 7}s`, animationDuration: `${32 + index * 5}s` }} />
            </g>
          ))}
          {junctions.map(([x, y], index) => (
            <g key={`${x}-${y}`}>
              <circle cx={x} cy={y} r="26" fill="url(#pathways-halo)" className="pathways-halo"
                style={{ animationDelay: `${-index * 1.7}s` }} />
              <circle cx={x} cy={y} r="8" className="pathways-ring" />
              <circle cx={x} cy={y} r="3" className="pathways-node" />
            </g>
          ))}
        </g>
      </svg>
    </div>
  );
}
