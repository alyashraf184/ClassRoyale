export const ADVISING_TIME_ZONE = 'Africa/Cairo';

const cairoParts = new Intl.DateTimeFormat('en-GB', {
  timeZone: ADVISING_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
});

// The calendar date in Cairo at `now`, as YYYY-MM-DD. The time-zone database supplies the
// offset, so Egypt's daylight saving time is followed without any hard-coded hours.
export function cairoDateOf(now = new Date()) {
  const parts = Object.fromEntries(cairoParts.formatToParts(now).map((part) => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

// Term dates are date-only values stored as UTC midnight, so their date is the UTC date.
function termDate(value) {
  return new Date(value).toISOString().slice(0, 10);
}

// Advising is open up to and including the advising-deadline DATE: until 23:59:59 Cairo
// time on that date. From Cairo midnight onwards the term's preferences are read-only.
export function isAdvisingOpen(term, now = new Date()) {
  return cairoDateOf(now) <= termDate(term.advisingDeadline);
}

// A term has ended once its last date has passed in Cairo.
export function hasTermEnded(term, now = new Date()) {
  return cairoDateOf(now) > termDate(term.termEnd);
}

// Lower bound for querying terms that have not ended: termEnd >= this value.
export function cairoToday(now = new Date()) {
  return new Date(`${cairoDateOf(now)}T00:00:00.000Z`);
}
