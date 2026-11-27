const STATUS_LABELS = new Map([
  ['Ready for Student Review', 'Ready for review'],
]);

const BLOCKING_STEP_LABELS = new Map([
  ['Awaiting confirmation', 'Awaiting confirmation'],
  ['Awaiting advisor approval', 'Advisor approval'],
  ['Deferred to next installment', 'Next installment'],
]);

export function displayWorkflowStatus(value) {
  return STATUS_LABELS.get(value) || value || '-';
}

export function displayBlockingStep(step, status) {
  if (!step || ['Processed', 'Done', 'Not Started'].includes(status)) return 'None';
  return BLOCKING_STEP_LABELS.get(step) || step;
}

export function standingTone(value) {
  const standing = String(value || '').toLowerCase();
  if (standing.includes('probation')) return 'negative';
  if (standing.includes('good')) return 'positive';
  return 'default';
}

export function statusTone(value) {
  const status = String(value || '').toLowerCase();
  if (status.includes('processed') || status.includes('completed') || status.includes('assigned')) return 'positive';
  if (status.includes('pending') || status.includes('review') || status.includes('approval')) return 'attention';
  if (status.includes('change') || status.includes('reopen') || status.includes('swap')) return 'info';
  if (status.includes('not started') || status.includes('draft')) return 'neutral';
  return 'default';
}
