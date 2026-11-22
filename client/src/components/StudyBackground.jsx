import { Backpack, BookOpen, Eraser, PenLine } from 'lucide-react';
import { useState } from 'react';

const studyTools = [
  { Icon: PenLine, size: 26, crossingTime: 48 },
  { Icon: BookOpen, size: 34, crossingTime: 60, visibleAtStart: true },
  { Icon: Eraser, size: 24, crossingTime: 54 },
  { Icon: Backpack, size: 36, crossingTime: 72 },
  { Icon: BookOpen, size: 37, crossingTime: 66, visibleAtStart: true },
  { Icon: PenLine, size: 26, crossingTime: 48, visibleAtStart: true },
  { Icon: Eraser, size: 28, crossingTime: 60 },
  { Icon: Backpack, size: 32, crossingTime: 72 },
  { Icon: Eraser, size: 22, crossingTime: 48, visibleAtStart: true },
  { Icon: BookOpen, size: 31, crossingTime: 66, visibleAtStart: true, startsNearFooter: true },
  { Icon: PenLine, size: 26, crossingTime: 54 },
].flatMap((tool) => [tool, tool]);
const edgePadding = 64;

function randomBetween(min, max) {
  return min + Math.random() * (max - min);
}

function makeTrip(tool, cycle) {
  const visibleAtStart = cycle === 0 && tool.visibleAtStart;
  // Keep a starter visible beside or below the opaque welcome panel on sign-in.
  const nearFooter = cycle === 0 && tool.startsNearFooter;
  const x = nearFooter ? randomBetween(.76, .81) : randomBetween(.18, .82);
  const y = nearFooter ? randomBetween(.79, .91) : randomBetween(.16, .91);
  const heading = randomBetween(0, 2 * Math.PI);
  const directionX = Math.cos(heading);
  const directionY = Math.sin(heading);
  const { innerWidth: width, innerHeight: height } = window;
  const horizontalGap = (directionX > 0 ? 1 - x : x) * width + edgePadding;
  const verticalGap = (directionY > 0 ? 1 - y : y) * height + edgePadding;
  const distance = Math.min(horizontalGap / Math.abs(directionX), verticalGap / Math.abs(directionY));
  // Scale the flight time by distance so the speed holds for every heading.
  const crossingTime = tool.crossingTime * 2 * (width <= 680 ? .76 : 1);
  const startAngle = randomBetween(-30, 30);

  return {
    cycle,
    x,
    y,
    travelX: directionX * distance,
    travelY: directionY * distance,
    duration: distance * crossingTime / (width + 2 * edgePadding),
    startAngle,
    endAngle: startAngle + randomBetween(-65, 65),
    wait: visibleAtStart ? 0 : randomBetween(.75, 5),
    startOpacity: visibleAtStart ? 1 : 0,
  };
}

function FloatingStudyTool({ tool }) {
  const { Icon, size } = tool;
  const [trip, setTrip] = useState(() => makeTrip(tool, 0));

  return (
    <Icon key={trip.cycle} strokeWidth={1.45} focusable="false"
      onAnimationEnd={(event) => {
        if (event.animationName === 'study-travel') setTrip(makeTrip(tool, trip.cycle + 1));
      }}
      style={{
        top: `${trip.y * 100}%`,
        left: `${trip.x * 100}%`,
        '--tool-size': `${size}px`,
        '--travel-x': `${trip.travelX}px`,
        '--travel-y': `${trip.travelY}px`,
        '--travel-duration': `${trip.duration}s`,
        '--start-angle': `${trip.startAngle}deg`,
        '--end-angle': `${trip.endAngle}deg`,
        '--appear-delay': `${trip.wait}s`,
        '--start-opacity': trip.startOpacity,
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
