// Preference timestamps are shown in Cairo time, whatever the viewer's own time zone.
export default function cairoTime(value, options) {
  if (!value) return 'Not recorded';
  return new Intl.DateTimeFormat(undefined, { timeZone: 'Africa/Cairo', ...options }).format(new Date(value));
}
