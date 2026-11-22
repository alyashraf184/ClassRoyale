import { Backpack, BookOpen, Eraser, PenLine } from 'lucide-react';

const studyTools = [
  { Icon: PenLine, x: '2.5%', y: '22%', size: 26, angle: '-18deg', duration: '21s', delay: '-4s' },
  { Icon: BookOpen, x: '45%', y: '15%', size: 34, angle: '12deg', duration: '28s', delay: '-17s' },
  { Icon: Eraser, x: '57%', y: '20%', size: 24, angle: '-9deg', duration: '23s', delay: '-11s' },
  { Icon: Backpack, x: '91%', y: '13%', size: 36, angle: '14deg', duration: '30s', delay: '-24s' },
  { Icon: BookOpen, x: '4%', y: '53%', size: 37, angle: '-14deg', duration: '27s', delay: '-10s' },
  { Icon: PenLine, x: '73%', y: '46%', size: 26, angle: '18deg', duration: '22s', delay: '-16s' },
  { Icon: Eraser, x: '95%', y: '57%', size: 28, angle: '9deg', duration: '25s', delay: '-6s' },
  { Icon: Backpack, x: '16%', y: '81%', size: 32, angle: '-11deg', duration: '29s', delay: '-23s' },
  { Icon: Eraser, x: '46%', y: '73%', size: 22, angle: '16deg', duration: '20s', delay: '-9s' },
  { Icon: BookOpen, x: '66%', y: '86%', size: 31, angle: '-13deg', duration: '26s', delay: '-14s' },
  { Icon: PenLine, x: '88%', y: '83%', size: 26, angle: '11deg', duration: '24s', delay: '-3s' },
];

export default function StudyBackground() {
  return (
    <div className="study-background" aria-hidden="true">
      {studyTools.map(({ Icon, x, y, size, angle, duration, delay }) => (
        <Icon key={x} size={size} strokeWidth={1.45} focusable="false"
          style={{ left: x, top: y, '--angle': angle, animationDuration: duration, animationDelay: delay }} />
      ))}
    </div>
  );
}
