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
