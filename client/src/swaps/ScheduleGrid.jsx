const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const types = ['lecture', 'tutorial', 'lab'];

export const meetingsFor = (slot) => slot?.meetings?.length ? slot.meetings : slot ? [slot] : [];

export default function ScheduleGrid({ courses = [] }) {
  const byDay = new Map(days.map((day) => [day, []]));
  for (const course of courses ?? []) {
    for (const type of types) {
      const group = course[type];
      for (const meeting of meetingsFor(group)) {
        if (meeting.startTime) byDay.get(meeting.day)?.push({ ...meeting, course, type, group: group.groupNumber });
      }
    }
  }

  return <div className="weekly-grid">
    {days.map((day) => {
      const meetings = byDay.get(day).sort((a, b) => a.startTime.localeCompare(b.startTime));
      return <section key={day} className="weekly-day">
        <h3>{day}</h3>
        {meetings.length === 0 && <p className="day-off">Day off</p>}
        {meetings.map(({ course, type, group, startTime, endTime, room }, index) =>
          <article key={`${course.courseCode}-${startTime}-${type}-${index}`} className={`weekly-slot slot-${type}`}>
            <span className="slot-time">{startTime}–{endTime}</span>
            <strong>{course.courseCode}</strong>
            <span>{course.courseName}</span>
            <span className="slot-group">{type} · {group}</span>
            {room && <span>{room}</span>}
          </article>
        )}
      </section>;
    })}
  </div>;
}
