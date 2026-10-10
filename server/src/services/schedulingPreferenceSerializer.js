// Shared mapping for scheduling preferences, used by the student routes (requirement 57)
// and the read-only staff routes (requirement 58), so both always describe an item alike.
export function preferenceItemSummary(item) {
  return {
    type: item.type,
    rank: item.rank,
    day: item.day ?? null,
    startTime: item.startTime ?? null,
    endTime: item.endTime ?? null,
    courseOffering: item.courseOffering ?? null,
    groupType: item.groupType ?? null,
    groupNumber: item.groupNumber ?? null,
    courseCode: item.courseCode ?? null,
    courseName: item.courseName ?? null,
  };
}

export function rankedItems(preference) {
  return [...(preference.items ?? [])].sort((left, right) => left.rank - right.rank);
}

// A set the student cleared (no items and no note) counts as "nothing submitted".
export function hasSubmittedPreferences(preference) {
  return Boolean(preference && (preference.items?.length || preference.note));
}

export function preferenceSummary(preference) {
  return {
    items: rankedItems(preference).map(preferenceItemSummary),
    note: preference.note ?? '',
    version: preference.version ?? 0,
    submittedAt: preference.submittedAt ?? null,
    updatedAt: preference.updatedAt ?? null,
  };
}
