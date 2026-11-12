import './animatedBackground.css';

const buildings = [
  'M60 100H310V170H140V290H60Z',
  'M190 220H350V390H190Z M220 250H320V360H220Z',
  'M40 520H270V600H120V740H40Z',
  'M230 740H430V910H230Z M260 770H400V880H260Z',
  'M520 30H750V130H670V90H600V130H520Z',
  'M1070 70H1320V150H1150V290H1070Z',
  'M1370 230H1540V440H1370Z M1400 260H1510V410H1400Z',
  'M1210 520H1510V600H1410V740H1310V600H1210Z',
  'M1040 800H1240V950H1040Z M1070 830H1210V920H1070Z',
  'M600 840H810V950H600Z',
];
const walkways = [
  'M100 290V450H390V660H330V740', 'M350 305H450V190H635V130',
  'M270 560H390 M120 690H190V825H230', 'M1150 220H1260V340H1370',
  'M1455 440V480H1160V680H1310', 'M1360 740V775H1140V800',
  'M430 825H510V760H705V840', 'M810 895H930V680H1160',
];
const trees = [[80, 370], [125, 400], [290, 680], [320, 630], [480, 110],
  [1000, 170], [1280, 410], [1315, 440], [1490, 810], [1445, 850], [960, 920]];

export default function AnimatedBackground({ subdued = false }) {
  return (
    <div className={`animated-background${subdued ? ' animated-background-subdued' : ''}`} aria-hidden="true">
      <svg className="campus-art" viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice" focusable="false">
        <defs>
          <radialGradient id="campus-fade">
            <stop offset="0%" stopColor="white" stopOpacity=".12" />
            <stop offset="70%" stopColor="white" stopOpacity=".8" />
            <stop offset="100%" stopColor="white" />
          </radialGradient>
          <mask id="campus-mask">
            <rect width="1600" height="1000" fill="url(#campus-fade)" />
          </mask>
        </defs>
        <g mask="url(#campus-mask)">
          {walkways.map((path, index) => (
            <g key={path}>
              <path d={path} className="campus-walkway" />
              <path d={path} pathLength="100" className="campus-pulse"
                style={{ animationDelay: `${-index * 2.9}s`, animationDuration: `${18 + index % 3 * 4}s` }} />
            </g>
          ))}
          {buildings.map((path, index) => (
            <g key={path}>
              <path d={path} className="campus-footprint" fillRule="evenodd" />
              <path d={path} pathLength="100" className="campus-outline"
                style={{ animationDelay: `${-index * 3.2}s` }} />
            </g>
          ))}
          {trees.map(([x, y]) => (
            <g key={`${x}-${y}`} className="campus-tree">
              <circle cx={x} cy={y} r="15" />
              <path d={`M${x - 5} ${y}h10 M${x} ${y - 5}v10`} />
            </g>
          ))}
          <g className="campus-courtyard">
            <circle cx="990" cy="560" r="52" />
            <circle cx="990" cy="560" r="39" />
            <path d="M990 508V480H1160 M990 612V680" />
          </g>
        </g>
      </svg>
    </div>
  );
}
