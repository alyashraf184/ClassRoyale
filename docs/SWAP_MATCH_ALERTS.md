# Swap Match Alerts — feature 1

Normal Students can open **Swap requests → Swap Match Alerts → Enable email alerts**.
The preference persists across sign-ins and can be turned off on the same page.
Alerts go to the signed-in student's account email, never an address supplied by a request.

The API checks enabled subscriptions at startup and every 60 seconds. Both accounts
must be active Normal Students with processed schedules, matching terms, subjects and
major/semester cohorts. The requester must want the recipient's current group. Closed
swap windows and started terms produce no alerts. The worker does not expire, complete,
withdraw or modify any swap or schedule.

An email links to **Open requests for my group** and keeps the other student's identity
private. A student with their own open request must withdraw it before accepting another,
as required by the existing completion workflow. Availability is revalidated at delivery
and again by the existing completion endpoint; email never reserves a match.

## Configuration

Uses the existing `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_SECURE`,
`MAIL_FROM` and `CLIENT_ORIGIN`. No new secrets or packages are required. Set
`CLIENT_ORIGIN` to the actual student-facing origin so email links open the right site.
Settings files are not modified by this feature. Missing/broken SMTP results in retry
backoff and a delivery warning on the alert panel after reloading the page.

New collections store subscriptions and delivery keys; no migration or seeding is required.
Unique keys and atomic leases prevent simultaneous workers/repeated scans from routinely
emailing the same request for the same student and current template. Failed delivery retries
with backoff. SMTP cannot guarantee exactly-once delivery if a process dies after the mail
server accepts a message but before its sent record is committed; retries use a stable Message-ID.

## Verification

Run `node --test server/test/swapMatchAlerts.test.js server/test/swapDestinations.test.js`
from the repository root. Tests use isolated temporary databases and fake email senders;
they never send real email. Run `npm run build` for client integration.

For a real inbox check, use two Normal Student accounts with matching subjects/cohort,
processed schedules in different groups and a term whose term-start and swap-deadline
dates are still in the future. Enable alerts on the recipient, then submit an eligible
request from the other account naming the recipient's group. Within roughly one scan
interval (plus queue/mail latency), expect one email; later scans should not repeat it.
Turn alerts off and verify new requests do not email. Reload the page to verify persistence.
Use disposable test records: do not change real term dates just to trigger an email.

Current Winter 2026 demo dates may already be closed. Enabling alerts alone in a closed
term is expected to send nothing. Real SMTP/inbox delivery remains a manual verification.
