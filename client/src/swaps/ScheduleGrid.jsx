const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const types = ['lecture', 'tutorial', 'lab'];
export const meetingsFor = (slot) => (slot?.meetings?.length ? slot.meetings : slot ? [slot] : []);
// Weekly grid for a list of processed-schedule courses (same markup as the existing schedule pages).
export default function ScheduleGrid({ courses }) {
  const slots = (courses ?? []).flatMap((course) => types.filter((type) => course[type]).flatMap((type) => meetingsFor(course[type])
    .map((m) => ({ ...m, groupNumber: course[type].groupNumber, type, courseCode: course.courseCode, courseName: course.courseName }))));
  return <div className="weekly-grid">{days.map((day) => <section className="weekly-day" key={day}><h3>{day}</h3>
    {slots.filter((slot) => slot.day === day).sort((a, b) => a.startTime.localeCompare(b.startTime)).map((slot) => <article className="weekly-slot" key={`${slot.courseCode}-${slot.type}-${slot.startTime}`}>
      <strong>{slot.courseCode}</strong><span>{slot.courseName}</span><span>{slot.type} · {slot.groupNumber}</span><span>{slot.startTime}–{slot.endTime}</span><span>{slot.room}</span></article>)}
    {!slots.some((slot) => slot.day === day) && <p className="day-off">Day off</p>}
  </section>)}</div>;
}
