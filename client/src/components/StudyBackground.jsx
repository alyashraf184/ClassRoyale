import { Backpack, BookOpen, Eraser, PenLine } from 'lucide-react';
import { useState } from 'react';

const studyTools = [
  { Icon: PenLine, size: 26, angle: '-18deg', duration: '24s' },
  { Icon: BookOpen, size: 34, angle: '12deg', duration: '30s', visibleAtStart: true },
  { Icon: Eraser, size: 24, angle: '-9deg', duration: '27s' },
  { Icon: Backpack, size: 36, angle: '14deg', duration: '36s' },
  { Icon: BookOpen, size: 37, angle: '-14deg', duration: '33s', visibleAtStart: true },
  { Icon: PenLine, size: 26, angle: '18deg', duration: '24s', visibleAtStart: true },
  { Icon: Eraser, size: 28, angle: '9deg', duration: '30s' },
  { Icon: Backpack, size: 32, angle: '-11deg', duration: '36s' },
  { Icon: Eraser, size: 22, angle: '16deg', duration: '24s', visibleAtStart: true },
  { Icon: BookOpen, size: 31, angle: '-13deg', duration: '33s', visibleAtStart: true, startsNearFooter: true },
  { Icon: PenLine, size: 26, angle: '11deg', duration: '27s' },
];

function randomBetween(min, max) {
  return min + Math.random() * (max - min);
}

function makeTrip(tool, cycle) {
  const visibleAtStart = cycle === 0 && tool.visibleAtStart;
  // Keep a starter visible beside or below the opaque welcome panel on sign-in.
  const nearFooter = cycle === 0 && tool.startsNearFooter;
  const x = nearFooter ? randomBetween(.76, .81) : randomBetween(.18, .82);
  const y = nearFooter ? randomBetween(79, 91) : randomBetween(16, 91);
  const reversed = Math.random() < .5;

  return {
    cycle,
    x,
    y,
    reversed,
    wait: visibleAtStart ? 0 : randomBetween(.75, 5),
    fadeTime: visibleAtStart ? '0s' : '1.2s',
  };
}

function FloatingStudyTool({ tool }) {
  const { Icon, size, angle, duration } = tool;
  const [trip, setTrip] = useState(() => makeTrip(tool, 0));

  return (
    <Icon key={trip.cycle} strokeWidth={1.45} focusable="false"
      onAnimationEnd={(event) => {
        if (event.animationName === 'study-travel') setTrip(makeTrip(tool, trip.cycle + 1));
      }}
      style={{
        top: `${trip.y}%`,
        '--rest-x': `${trip.x * 100}%`,
        '--tool-size': `${size}px`,
        '--angle': angle,
        '--travel-time': duration,
        '--travel-direction': trip.reversed ? 'reverse' : 'normal',
        '--start-progress': trip.reversed ? 1 - trip.x : trip.x,
        '--appear-delay': `${trip.wait}s`,
        '--fade-time': trip.fadeTime,
      }} />
  );
}

export default function StudyBackground() {
  return (
    <div className="study-background" aria-hidden="true">
      {studyTools.map((tool, index) => <FloatingStudyTool key={index} tool={tool} />)}
    </div>
  );
}
