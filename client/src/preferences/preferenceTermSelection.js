export function selectPreferenceTermId(terms, contextTermId, selectedTermId) {
  if (contextTermId) return contextTermId;
  if (terms.some((term) => term.id === selectedTermId)) return selectedTermId;
  const latest = terms.filter((term) => term.hasPreferences).sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0))[0];
  return latest?.id || terms.find((term) => term.isOpen)?.id || terms[0]?.id || '';
}
