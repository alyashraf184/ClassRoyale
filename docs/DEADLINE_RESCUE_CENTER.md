# Deadline Rescue Center — feature 2

Normal Students and Advising Students can open **Deadline Rescue Center** from the
workspace menu or Overview. The page is a read-only view of their own stored dates.
It has Refresh, direct action links, and Back to overview. It refreshes once a minute
and on window focus so a long-open page does not retain yesterday's countdown.

- Normal Students see the optional whole-schedule swap window. Its effective final
  date is the earlier of the configured swap deadline and the day before term start,
  matching the existing rule that swaps cannot complete once the term starts.
- Advising Students see the advising/review deadline, optional scheduling preferences,
  and whether the next step belongs to staff or the student. Completed schedules and
  saved preferences are labelled completed, not overdue. Incomplete draft contents
  and staff-only validation notes are never returned.
- Approved extra-hours requests requiring a payment choice appear as undated tasks.
  Deferred installments use their stored due dates, or explicitly say no date is set.
  The feature does not invent a payment deadline or initiate any financial action.
- Term and teaching start/end dates are informational calendar entries, not tasks.

Term context uses the latest open advising draft first, then the student's enrolled
term using the existing enrollment helper, then the current scheduling term if no
enrollment/draft is found. Only that term's advising/swap dates are shown; arbitrary
future terms are not presented as student obligations. Outstanding extra-hours
installments and payment choices are included even if they belong to another term.

Date-only deadlines remain open through the final Cairo calendar date. Counts use
Cairo's calendar (including daylight saving), not the browser's timezone. A passed
date does not imply the system grants an extension; the existing action endpoints
continue enforcing their existing rules. This page does not mark anything completed,
change dates, expire requests, or send new emails.

## Verification

Run `node --test server/test/deadlineRescue.test.js` and `npm run build`.
Tests use isolated temporary databases. No data migration or configuration is needed.

For manual testing, sign in as Ahmed (Normal Student) and Mohamed (Advising Student),
open the page, test Refresh, action links, Back to overview, and a browser reload of
`#/deadlines`. Check the narrow-screen workspace menu as well as desktop navigation.
Past Winter 2026 dates are expected to show as closed/passed, while processed work
stays completed. A deferred installment without a stored due date must say Date not set.
Staff roles have no menu entry and the API rejects their access.
