// Weekly timetable as a grid of days (rows) by GUC teaching slots (columns). Used by My schedule,
// staff schedule reviews and the swap pages. On phones each day collapses to its own classes.

// GUC's five daily teaching slots; the timetable generator places classes in these.
export const TEACHING_SLOTS = [
  ['08:15', '09:45'], ['10:00', '11:30'], ['11:45', '13:15'], ['13:45', '15:15'], ['15:45', '17:15'],
];
const WEEK = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const TEACHING_DAYS = WEEK.slice(0, 6);
const TYPES = ['lecture', 'tutorial', 'lab'];

export const meetingsFor = (slot) => slot?.meetings?.length ? slot.meetings : slot ? [slot] : [];

const minutes = (time) => {
  const [hours, mins] = String(time).split(':').map(Number);
  return hours * 60 + mins;
};
const shortTime = (time) => String(time).replace(/^0/, '');
const timeRange = (start, end) => `${shortTime(start)}–${shortTime(end)}`;
const ORDINALS = ['1st', '2nd', '3rd', '4th', '5th'];
const slotName = (index) => `${ORDINALS[index] ?? `${index + 1}th`} slot`;

// The slot a meeting overlaps most; -1 when it falls outside every slot.
function slotIndexFor(meeting) {
  const start = minutes(meeting.startTime);
  const end = minutes(meeting.endTime || meeting.startTime);
  let best = -1;
  let bestOverlap = 0;
  TEACHING_SLOTS.forEach(([slotStart, slotEnd], index) => {
    const overlap = Math.min(end, minutes(slotEnd)) - Math.max(start, minutes(slotStart));
    if (overlap > bestOverlap) { best = index; bestOverlap = overlap; }
  });
  return best;
}

function ClassCard({ meeting, clash, highlight }) {
  const { course, type, group, startTime, endTime, room, slotIndex } = meeting;
  const [slotStart, slotEnd] = TEACHING_SLOTS[slotIndex] ?? [];
  const offSlot = slotIndex < 0 || startTime !== slotStart || endTime !== slotEnd;
  return (
    <div className={`timetable-class slot-${type}${clash ? ' is-clash' : ''}${highlight ? ' is-highlight' : ''}`}>
      <strong>{course.courseCode}</strong>
      {course.courseName && <span className="timetable-class-name">{course.courseName}</span>}
      <span className="timetable-class-meta">
        <span className="timetable-class-type">{type}</span> · {group}{room ? ` · ${room}` : ''}
      </span>
      {offSlot && endTime && <span className="timetable-class-time">{timeRange(startTime, endTime)}</span>}
    </div>
  );
}

// `highlight` ({ courseCode, type }) outlines one class, for example a proposed slot change.
export default function ScheduleGrid({ courses = [], highlight = null }) {
  const isHighlighted = (meeting) => Boolean(highlight && meeting.course.courseCode === highlight.courseCode && meeting.type === highlight.type);
  const cells = new Map();
  const outside = [];
  for (const course of courses ?? []) {
    for (const type of TYPES) {
      const group = course[type];
      for (const meeting of meetingsFor(group)) {
        if (!meeting.startTime || !meeting.day) continue;
        const entry = { ...meeting, course, type, group: group.groupNumber, slotIndex: slotIndexFor(meeting) };
        if (entry.slotIndex < 0) { outside.push(entry); continue; }
        const key = `${meeting.day}|${entry.slotIndex}`;
        cells.set(key, [...(cells.get(key) ?? []), entry]);
      }
    }
  }
  const busyDays = new Set([...cells.keys()].map((key) => key.split('|')[0]));
  const days = WEEK.filter((day) => TEACHING_DAYS.includes(day) || busyDays.has(day));

  return (
    <div className="timetable-wrap">
      <table className="timetable">
        <caption className="visually-hidden">Weekly timetable by day and teaching slot</caption>
        <thead>
          <tr>
            <th scope="col" className="timetable-corner"><span className="visually-hidden">Day</span></th>
            {TEACHING_SLOTS.map(([start, end], index) => (
              <th scope="col" key={start}>
                <span className="timetable-slot-name">{slotName(index)}</span>
                <span className="timetable-slot-time">{timeRange(start, end)}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {days.map((day) => {
            const dayOff = !busyDays.has(day);
            return (
              <tr key={day} className={dayOff ? 'is-day-off' : undefined}>
                <th scope="row">{day}</th>
                {dayOff ? (
                  <td colSpan={TEACHING_SLOTS.length} className="timetable-day-off">Day off</td>
                ) : TEACHING_SLOTS.map(([start, end], index) => {
                  const meetings = (cells.get(`${day}|${index}`) ?? []).sort((a, b) => a.startTime.localeCompare(b.startTime));
                  return (
                    <td key={start} className={meetings.length ? 'has-class' : 'is-empty'}
                      data-slot={`${slotName(index)} · ${timeRange(start, end)}`}>
                      <div className="timetable-cell-content">
                        {meetings.map((meeting, position) => (
                          <ClassCard key={`${meeting.course.courseCode}-${meeting.type}-${position}`}
                            meeting={meeting} clash={meetings.length > 1} highlight={isHighlighted(meeting)} />
                        ))}
                      </div>
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
      {outside.length > 0 && (
        <div className="timetable-outside">
          <p>Outside the standard teaching slots</p>
          {outside.map((meeting, position) => (
            <div key={`${meeting.course.courseCode}-${meeting.type}-${position}`} className="timetable-outside-row">
              <span>{meeting.day}</span>
              <ClassCard meeting={meeting} clash={false} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
