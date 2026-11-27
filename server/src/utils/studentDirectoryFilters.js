// A single selection arrives as a string. Checklists repeat the same query parameter.
export function readStudentDirectoryFilters(query, keys) {
  const filters = {};
  for (const key of keys) {
    const value = query[key];
    const values = value === undefined ? [] : Array.isArray(value) ? value : [value];
    if (values.length > 100 || values.some((item) => typeof item !== 'string' || item.length > 200)) {
      return { error: `Invalid ${key} filter.` };
    }
    filters[key] = [...new Set(values.map((item) => item.trim()).filter(Boolean))];
  }
  return { filters };
}
