import assert from 'node:assert/strict';
import test from 'node:test';
import { validateTermInput } from '../src/validation/termValidation.js';

const term = (season, year, termStart, termEnd) => ({
  season, year, termStart, termEnd, teachingStart: termStart, teachingEnd: termEnd,
  advisingDeadline: termStart, swapDeadline: termStart,
});

test('a term must start in its season, in the year it is named for', () => {
  // Accepted: the seed's terms and the edges of each window.
  for (const input of [
    term('Winter', 2026, '2026-12-05', '2027-04-10'), term('Winter', 2025, '2025-09-20', '2026-01-25'),
    term('Winter', 2026, '2026-08-01', '2026-12-31'), term('Winter', 2026, '2027-01-31', '2027-05-01'),
    term('Spring', 2027, '2027-04-24', '2027-08-07'), term('Spring', 2026, '2026-02-07', '2026-06-20'),
    term('Summer', 2026, '2026-07-05', '2026-08-28'), term('Summer', 2026, '2026-09-30', '2026-10-30'),
  ]) assert.equal(validateTermInput(input).fieldErrors.termStart, undefined, `${input.season} ${input.year} ${input.termStart}`);

  // Refused: summer dates in the year before the name, and starts a day outside the window.
  assert.equal(validateTermInput(term('Winter', 2006, '2005-07-07', '2005-08-25')).fieldErrors.termStart,
    'A Winter 2006 term must start between 1 Aug 2006 and 31 Jan 2007.');
  for (const input of [
    term('Winter', 2026, '2026-07-31', '2026-12-01'), term('Winter', 2026, '2027-02-01', '2027-06-01'),
    term('Spring', 2027, '2027-01-31', '2027-05-01'), term('Spring', 2030, '2019-02-07', '2019-06-20'),
    term('Summer', 2026, '2026-05-31', '2026-08-01'), term('Summer', 2026, '2026-10-01', '2026-11-01'),
  ]) assert.match(validateTermInput(input).fieldErrors.termStart ?? '', /must start between/, `${input.season} ${input.year} ${input.termStart}`);
});
