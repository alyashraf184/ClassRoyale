import { Check, ChevronDown, Search, Square, SquareCheck } from 'lucide-react';
import { Children, isValidElement, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import './dropdown.css';

function optionText(children) {
  return Children.toArray(children).map((child) => isValidElement(child) ? optionText(child.props.children) : String(child)).join('');
}

function collectOptions(children) {
  return Children.toArray(children).flatMap((child) => {
    if (!isValidElement(child)) return [];
    if (child.type === 'option') return [{ value: String(child.props.value ?? optionText(child.props.children)), label: optionText(child.props.children), disabled: child.props.disabled, hidden: child.props.hidden }];
    return collectOptions(child.props.children);
  });
}

// Every word typed must appear in the label; spaces are ignored too, so "csen401" finds "CSEN 401".
function matches(label, query) {
  const text = label.toLowerCase();
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  return words.every((word) => text.includes(word)) || text.replace(/\s+/g, '').includes(query.toLowerCase().replace(/\s+/g, ''));
}

// Accepts the same option children and change-event shape as a select. With `searchable`, the open
// menu starts with a search box that filters the options as you type.
export default function Dropdown({ children, value = '', onChange, multiple = false, searchable = false, searchPlaceholder = 'Type to search', id, disabled, required, name, className = '', ...props }) {
  const generatedId = useId();
  const controlId = id || `dropdown-${generatedId}`;
  const menuId = `${controlId}-menu`;
  const trigger = useRef(null);
  const menu = useRef(null);
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState(null);
  const [active, setActive] = useState(0);
  const typeahead = useRef({ text: '', time: 0 });
  const search = useRef(null);
  const [query, setQuery] = useState('');
  const allOptions = collectOptions(children);
  // While searching, the empty "Select …" placeholder is hidden and only matches are listed.
  // Hidden options (placeholders such as "Unassigned") label the closed field but aren't listed.
  const listed = allOptions.filter((option) => !option.hidden);
  const options = searchable && query.trim()
    ? listed.filter((option) => option.value !== '' && matches(option.label, query))
    : listed;
  const values = multiple ? (Array.isArray(value) ? value.map(String) : []) : [String(value)];
  const selected = allOptions.filter((option) => values.includes(option.value) && (!multiple || option.value !== ''));
  const allOption = allOptions.find((option) => option.value === '');
  const display = multiple ? (selected.length ? selected.map((option) => option.label).join(', ') : allOption?.label || 'All') : selected[0]?.label || allOptions[0]?.label || 'Select';

  function close(restoreFocus = false) {
    setOpen(false);
    if (restoreFocus) trigger.current?.focus();
  }

  function choose(option) {
    if (option.disabled) return;
    const next = multiple
      ? option.value === '' ? [] : values.includes(option.value) ? values.filter((item) => item !== option.value) : [...values, option.value]
      : option.value;
    onChange?.({ target: { value: next, name }, currentTarget: { value: next, name } });
    if (!multiple) close(true);
  }

  function show() {
    if (disabled) return;
    setQuery('');
    const selectedIndex = listed.findIndex((option) => !option.disabled && values.includes(option.value));
    setActive(selectedIndex >= 0 ? selectedIndex : listed.findIndex((option) => !option.disabled));
    setOpen(true);
  }

  function filter(text) {
    setQuery(text);
    const next = searchable && text.trim()
      ? listed.filter((option) => option.value !== '' && matches(option.label, text))
      : listed;
    setActive(Math.max(0, next.findIndex((option) => !option.disabled)));
  }

  useLayoutEffect(() => {
    if (!open) return;
    function place() {
      const rect = trigger.current.getBoundingClientRect();
      const below = window.innerHeight - rect.bottom - 16;
      const above = rect.top - 16;
      const upwards = below < Math.min(280, allOptions.length * 50 + 16) && above > below;
      setPosition({
        left: Math.max(8, Math.min(rect.left, window.innerWidth - rect.width - 8)),
        width: Math.min(rect.width, window.innerWidth - 16),
        maxHeight: Math.min(450, upwards ? above : below),
        ...(upwards ? { bottom: window.innerHeight - rect.top + 8 } : { top: rect.bottom + 8 }),
      });
    }
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, allOptions.length]);

  useEffect(() => {
    if (!open || !position) return;
    (searchable ? search.current : menu.current)?.focus({ preventScroll: true });
  }, [open, Boolean(position)]);

  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);

  useEffect(() => {
    if (!open) return;
    function dismiss(event) {
      if (!trigger.current?.contains(event.target) && !menu.current?.contains(event.target)) close();
    }
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('focusin', dismiss);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('focusin', dismiss);
    };
  }, [open]);

  useEffect(() => {
    if (open) menu.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active, open, Boolean(position)]);

  function onKeyDown(event) {
    if (event.key === 'Escape') { event.preventDefault(); close(true); return; }
    if (event.key === 'Tab') { close(true); return; }
    // In the search box, Space types and Home/End move the caret.
    if (searchable && (event.key === ' ' || event.key === 'Home' || event.key === 'End')) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (options[active]) choose(options[active]);
      return;
    }
    let index = active;
    if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      event.preventDefault();
      const direction = event.key === 'ArrowUp' || event.key === 'End' ? -1 : 1;
      index = event.key === 'Home' ? -1 : event.key === 'End' ? options.length : active;
      for (let count = 0; count < options.length; count += 1) {
        index = (index + direction + options.length) % options.length;
        if (!options[index].disabled) break;
      }
      if (!options.length) index = 0;
    } else if (!searchable && event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const now = Date.now();
      const text = (now - typeahead.current.time < 700 ? typeahead.current.text : '') + event.key.toLowerCase();
      typeahead.current = { text, time: now };
      const match = options.findIndex((option) => !option.disabled && String(option.label).toLowerCase().startsWith(text));
      if (match >= 0) index = match;
    }
    setActive(index);
  }

  const optionList = options.map((option, index) => {
        const checked = multiple && option.value === '' ? values.length === 0 : values.includes(option.value);
        return <div id={`${menuId}-${index}`} key={option.value} data-index={index} role="option" aria-selected={checked} aria-disabled={option.disabled || undefined}
          className={`ui-dropdown-option ${checked ? 'is-selected' : ''} ${index === active ? 'is-active' : ''} ${option.disabled ? 'is-disabled' : ''}`}
          onMouseMove={() => setActive(index)} onMouseDown={(event) => event.preventDefault()} onClick={() => choose(option)}>
          {multiple && option.value !== '' && (
            checked ? <SquareCheck size={16} aria-hidden="true" /> : <Square size={16} aria-hidden="true" />
          )}
          {!multiple && <span className="ui-dropdown-check" aria-hidden="true">{checked && <Check size={15} />}</span>}
          <span>{option.label}</span>
        </div>;
      });

  return <div className={`ui-dropdown ${className}`}>
    <button {...props} id={controlId} ref={trigger} type="button" className="ui-dropdown-trigger" disabled={disabled}
      aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? menuId : undefined} aria-describedby={[`${controlId}-value`, props['aria-describedby']].filter(Boolean).join(' ')}
      onClick={() => open ? close() : show()} onKeyDown={(event) => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); show(); }
      }}>
      <span id={`${controlId}-value`} className="ui-dropdown-value">{display}</span><ChevronDown className="ui-dropdown-arrow" size={16} aria-hidden="true" />
    </button>
    {!multiple && <select className="ui-dropdown-native" tabIndex={-1} aria-hidden="true" name={name} value={value}
      disabled={disabled} required={required} onChange={onChange} onInvalid={(event) => { event.preventDefault(); trigger.current?.focus(); show(); }}>
      {children}
    </select>}
    {open && position && createPortal(searchable ? (
      <div ref={menu} className="ui-dropdown-menu is-searchable" style={position} onKeyDown={onKeyDown}>
        <div className="ui-dropdown-search">
          <Search size={16} aria-hidden="true" />
          <input ref={search} type="search" value={query} placeholder={searchPlaceholder} autoComplete="off"
            role="combobox" aria-expanded="true" aria-controls={menuId} aria-autocomplete="list" aria-label={searchPlaceholder}
            aria-activedescendant={options[active] ? `${menuId}-${active}` : undefined}
            onChange={(event) => filter(event.target.value)} />
        </div>
        <div id={menuId} role="listbox" aria-labelledby={controlId} className="ui-dropdown-list">
          {optionList}
          {!options.length && <p className="ui-dropdown-empty">No matches for “{query.trim()}”.</p>}
        </div>
      </div>
    ) : <div id={menuId} ref={menu} className="ui-dropdown-menu" style={position} role="listbox" tabIndex={-1}
      aria-labelledby={controlId}
      aria-multiselectable={multiple || undefined} aria-activedescendant={options[active] ? `${menuId}-${active}` : undefined} onKeyDown={onKeyDown}>
      {optionList}
    </div>, document.body)}
  </div>;
}
