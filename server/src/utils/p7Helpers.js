// Person 7: small helpers shared by the P7 query builders and routes (financial records,
// schedule activity history). Moved here unchanged so each one exists in one place.

// Every regex built from user input goes through this: the text is matched literally.
export const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Query values must be one plain positive whole number; anything else is refused by calling
// `invalid(message)`, which each caller supplies so it throws its own error type.
export function positiveInteger(value, name, invalid) {
  if (typeof value !== 'string' || !/^[1-9]\d{0,14}$/.test(value)) invalid(`${name} must be a positive whole number.`);
  return Number(value);
}

// Exports always cover every matching row, so paging parameters are ignored rather than
// validated (export?page=0 is not an error). The list routes still validate them.
export function withoutPaging({ page, limit, ...params }) {
  return params;
}
