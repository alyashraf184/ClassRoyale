import assert from 'node:assert/strict';
import test from 'node:test';
import Course from '../src/models/Course.js';
import { validateCourseFields } from '../src/validation/courseValidation.js';
import { planCourseImport } from '../src/validation/courseImport.js';
import { validateOfferingSlots } from '../src/validation/courseOfferingValidation.js';

const baseCourse = {
  code: 'CSEN 102',
  name: 'Introduction to Computer Science',
  type: 'core',
  faculty: 'CSEN',
  recommendedSemester: 1,
  offeringSeasons: ['Winter'],
  prerequisites: [],
};

test('catalogue credits and offering weekly slots', async (t) => {
  await t.test('catalogue stores an even credit-hour total without weekly slot counts', () => {
    const result = validateCourseFields({ ...baseCourse, creditHours: '6' });
    assert.equal(result.isValid, true);
    assert.equal(result.value.creditHours, 6);
    assert.equal('lectureSlots' in result.value, false);
  });

  await t.test('accepts odd course credits', () => {
    const result = validateCourseFields({ ...baseCourse, creditHours: '5' });
    assert.equal(result.isValid, true);
    assert.equal(result.value.creditHours, 5);
  });

  await t.test('validates an offering against exactly one slot per two course credits', () => {
    const matching = validateOfferingSlots({ lectureSlots: 1, tutorialSlots: 1, labSlots: 0 }, 4);
    assert.deepEqual(matching.fieldErrors, {});
    assert.deepEqual(matching.slots, { lectureSlots: 1, tutorialSlots: 1, labSlots: 0 });

    const excess = validateOfferingSlots({ lectureSlots: 1, tutorialSlots: 1, labSlots: 1 }, 4);
    assert.match(excess.fieldErrors.slots, /exactly 2/);

    const missing = validateOfferingSlots({ lectureSlots: 1, tutorialSlots: 0, labSlots: 0 }, 4);
    assert.match(missing.fieldErrors.slots, /exactly 2/);

    const fractional = validateOfferingSlots({ lectureSlots: 1.5, tutorialSlots: 0, labSlots: 0 }, 4);
    assert.match(fractional.fieldErrors.lectureSlots, /whole number/);
  });

  await t.test('CSV import includes total credits only, not weekly slot allocation', () => {
    const csv = [
      'code,name,credit_hours,course_type,faculty_major,recommended_semester,offering_seasons,prerequisites',
      'AS 102,English,2,core,CSEN,1,Winter,',
    ].join('\n');
    const valid = planCourseImport(csv, []);
    assert.deepEqual(valid.errors, []);
    assert.equal(valid.courses[0].creditHours, 2);

    assert.equal(valid.courses[0].creditHours, 2);
  });

  await t.test('Mongoose accepts odd whole credits and rejects fractions', async () => {
    const matching = new Course({ ...baseCourse, creditHours: 6 });
    await assert.doesNotReject(matching.validate());

    await assert.doesNotReject(new Course({ ...baseCourse, creditHours: 5 }).validate());
    const invalid = new Course({ ...baseCourse, creditHours: 5.5 });
    await assert.rejects(invalid.validate(), (error) => Boolean(error.errors.creditHours));
  });
});
