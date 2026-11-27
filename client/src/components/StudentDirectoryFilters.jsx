import { useState } from 'react';
import Dropdown from './Dropdown.jsx';

function directoryFields(options) {
  const advising = Boolean(options.advisingReasons);
  const advisors = options.advisors.map((advisor) => ({
    value: advisor.id,
    label: advising ? `${advisor.fullName} — ${advisor.email}` : advisor.fullName,
  }));
  if (advising) {
    advisors.unshift(
      { value: 'me', label: 'My assigned students' },
      { value: 'unassigned', label: 'Unassigned students' },
    );
  }

  return [
    ['studentType', 'Student type', options.studentTypes, 'All student types'],
    ['advisor', 'Assigned Advisor', advisors, 'All advisors'],
    ['major', 'Major', options.majors, 'All majors'],
    ['semester', 'Current semester', options.semesters, 'All semesters'],
    ['academicStanding', 'Academic standing', options.academicStandings, 'All standings'],
    ['advisingReason', 'Advising reason', options.advisingReasons],
    ['workflowStatus', advising ? 'Schedule status' : 'Workflow status', options.workflowStatuses, 'All workflow statuses'],
    ['blockingStep', 'Blocking step', options.blockingSteps, 'All blocking steps'],
    ['pendingRequestType', 'Pending-request type', options.pendingRequestTypes],
    ['accountStatus', 'Account status', options.accountStatuses, 'All accounts'],
  ].filter(([, , choices]) => choices).map(([key, label, choices, allLabel]) => {
    const items = choices.filter(Boolean).map((choice) =>
      typeof choice === 'string' ? { value: choice, label: choice } : choice);
    return { key, label, items, allLabel: allLabel || 'All', multiple: items.length >= 3 };
  });
}

export function useStudentDirectoryFilters(initialOptions) {
  const [fields, setFields] = useState(() => directoryFields(initialOptions));
  const [values, setValues] = useState({});

  function setOptions(options) {
    const nextFields = directoryFields(options);
    setFields(nextFields);
    // A refreshed directory can lose choices or switch back to a single select.
    setValues((current) => {
      const next = {};
      for (const { key, items, multiple } of nextFields) {
        const valid = current[key]?.filter((value) => items.some((item) => item.value === value));
        if (valid?.length) next[key] = multiple ? valid : valid.slice(0, 1);
      }
      return next;
    });
  }

  const params = new URLSearchParams();
  for (const { key } of fields) {
    for (const value of values[key] || []) params.append(key, value);
  }
  const activeCount = Object.values(values).filter((selected) => selected.length > 0).length;
  const change = (key, selected) => setValues((current) => ({ ...current, [key]: selected }));
  return { fields, values, setOptions, change, clear: () => setValues({}), query: params.toString(), activeCount };
}

export function DirectoryChoiceFilter({ id, label, items, allLabel, selected, onChange }) {
  const multiple = items.length >= 3;
  return (
      <div className="advising-search-field">
        <label htmlFor={id}>{label}</label>
        <Dropdown id={id} multiple={multiple} value={multiple ? selected : selected[0] || ''}
          onChange={({ target: { value } }) => onChange(multiple ? value : [value].filter(Boolean))}>
          <option value="">{allLabel}</option>
          {items.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
        </Dropdown>
      </div>
  );
}

export default function StudentDirectoryFilters({ directory, idPrefix }) {
  return directory.fields.map(({ key, label, items, allLabel }) => (
    <DirectoryChoiceFilter key={key} id={`${idPrefix}-${key}`} label={label} items={items} allLabel={allLabel}
      selected={directory.values[key] || []} onChange={(selected) => directory.change(key, selected)} />
  ));
}
