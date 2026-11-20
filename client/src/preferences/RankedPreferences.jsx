import './preferences.css';

const TYPE_LABELS = {
  prefer_day: 'Preferred day',
  avoid_day: 'Avoided day',
  prefer_time_range: 'Preferred time',
  avoid_time_range: 'Avoided time',
  preferred_group: 'Preferred group',
  day_off: 'Day off',
};

function describe(item) {
  if (item.type === 'prefer_time_range' || item.type === 'avoid_time_range') {
    return `${item.startTime}–${item.endTime} on ${item.day || 'any day'}`;
  }
  if (item.type === 'preferred_group') {
    const course = [item.courseCode, item.courseName].filter(Boolean).join(' · ');
    const group = [item.groupType, item.groupNumber].filter((value) => value != null).join(' ');
    return [course, group].filter(Boolean).join(' · ');
  }
  return item.day;
}

export default function RankedPreferences({ items }) {
  return (
    <ol className="preferences-list" aria-label="Preferences in priority order, 1 is the highest">
      {items.map((item) => (
        <li key={item.rank}>
          <span className="preferences-rank" aria-hidden="true">{item.rank}</span>
          <div className="preferences-item-text">
            <span className="preferences-item-type">{TYPE_LABELS[item.type] || 'Scheduling preference'}</span>
            <strong><span className="preferences-sr-only">Priority {item.rank}. </span>{describe(item)}</strong>
          </div>
          {item.type === 'preferred_group' && item.currentlyAvailable === false && (
            <span className="status-badge preferences-unavailable">No longer available</span>
          )}
        </li>
      ))}
    </ol>
  );
}
