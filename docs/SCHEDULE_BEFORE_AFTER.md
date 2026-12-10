# Schedule Before & After — feature 3

The comparison is available in three existing workflows:

- **Advisor/Coordinator → Student record → Open draft schedule:** Before is a memory
  snapshot of the draft when this editor opened. After is the latest successfully saved
  draft. Existing autosave is unchanged; each successful course/slot/project change
  updates the comparison. Refreshes inside the editor preserve the baseline. Leaving
  the editor, opening a different draft, or reloading the browser starts a new baseline.
- **Advising Student → Slot-change requests:** selecting acceptable groups shows the
  current schedule against the most recently selected group's proposed replacement.
  Multiple selected groups are alternatives, not simultaneous changes. No schedule is
  changed by this preview, and an Advisor still decides the final replacement.
- **Advisor/Coordinator → Slot-change request review:** selecting a replacement group
  updates the comparison before approval. The original capacity/clash/permission checks
  and approval confirmation still apply.

Changes are listed with text labels and highlighted borders: added/removed courses,
added/removed sessions, moved times/days, changed groups/rooms, course credits and
bachelor-project season. Expand **Show before and after timetables** to view the whole
week side by side (stacked on phones). Repeated weekly meetings are all included.

Impact metrics show course count, course credits, campus days and time gaps between
assigned sessions on the same day. Overlapping sessions are merged when calculating
gaps. The slot-change APIs do not supply credits, so credits display “—” there rather
than an invented zero. Bachelor-project credits are not inferred. This comparison is
not an undo function and does not promise seats or validate a proposal.

No API, database schema, permission, save behavior, or existing timetable component
was changed. Baselines are local component memory only and are not persisted in browser
storage or transmitted to a new service.

## Verification

Run `node --test server/test/scheduleComparison.test.js` and `npm run build`.

For manual testing, open an editable draft, change one assigned group, and confirm
the old/new group and meetings remain visible after the save. Add/remove a course
and inspect counts, credits and highlighted sessions. An unsuccessful save must not
show the rejected selection as saved. Navigate away and reopen to verify baseline reset.

For slot requests, select two different alternatives and confirm the After column
updates to the selected option. Expand the weekly comparison, then cancel/back out:
no request or approval is submitted by viewing the comparison. Check desktop and phone
layouts. Closed/processed student schedules retain their existing request restrictions.
