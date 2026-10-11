const SLOT_FIELDS = [
  ['lectureSlots', 'Lecture slots'],
  ['tutorialSlots', 'Tutorial slots'],
  ['labSlots', 'Lab slots'],
];

export function validateOfferingSlots(values, creditHours) {
  const fieldErrors = {};
  const slots = {};

  for (const [field, label] of SLOT_FIELDS) {
    const value = values[field];
    const count = value === '' || value == null ? null : Number(value);
    if (!Number.isInteger(count) || count < 0) {
      fieldErrors[field] = `${label} must be a non-negative whole number.`;
    } else {
      slots[field] = count;
    }
  }

  if (Object.keys(fieldErrors).length) return { fieldErrors, slots };

  const expectedSlots = creditHours / 2;
  const actualSlots = SLOT_FIELDS.reduce((total, [field]) => total + slots[field], 0);
  if (!Number.isInteger(expectedSlots) || expectedSlots < 1) {
    fieldErrors.creditHours = 'The selected course must have an even positive credit-hour total.';
  } else if (actualSlots !== expectedSlots) {
    fieldErrors.slots = `Weekly lecture, tutorial and lab slots must total exactly ${expectedSlots} for this ${creditHours}-credit course.`;
  }

  return { fieldErrors, slots };
}
