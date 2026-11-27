export default function WorkspaceTabs({ tabs, activeId, onChange, label, idPrefix }) {
  function onKeyDown(event) {
    const buttons = Array.from(event.currentTarget.querySelectorAll('[role="tab"]'));
    const index = buttons.indexOf(event.target);
    const next = {
      ArrowRight: (index + 1) % buttons.length,
      ArrowLeft: (index + buttons.length - 1) % buttons.length,
      Home: 0,
      End: buttons.length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    buttons[next].focus();
    onChange(tabs[next].id);
  }

  return (
    <div className="workspace-tabs no-print" role="tablist" aria-label={label} onKeyDown={onKeyDown}>
      {tabs.map(({ id, label }) => (
        <button key={id} type="button" role="tab" className="workspace-tab"
          id={`${idPrefix}-tab-${id}`} aria-controls={`${idPrefix}-tab-panel`}
          aria-selected={id === activeId} tabIndex={id === activeId ? 0 : -1}
          onClick={() => onChange(id)}>
          {label}
        </button>
      ))}
    </div>
  );
}
