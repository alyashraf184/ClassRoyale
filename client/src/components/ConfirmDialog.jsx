import { useId, useLayoutEffect, useRef, useState } from 'react';
import { ArrowRight, Check, CircleCheck, Info, TriangleAlert, X } from 'lucide-react';
import { createPortal } from 'react-dom';
import Button from './Button.jsx';
import './confirmDialog.css';

// The one confirmation dialog for critical actions. A tinted header names the action and its tone;
// below it, `details` lists exactly what is affected ([label, value] rows; use <Change> for
// old → new values) and `effects` says what happens ([kind, text] with kind 'lost', 'kept' or
// 'note'), so people see what is kept as well as what is lost before they confirm.
//
// tone: 'danger' (deletes, removals; red confirm), 'caution' (hard-to-undo changes) or 'confirm'
// (deliberate steps such as payments or processing).
const TONES = {
  danger: { Icon: TriangleAlert, button: 'danger' },
  caution: { Icon: TriangleAlert, button: 'primary' },
  confirm: { Icon: CircleCheck, button: 'primary' },
};
const EFFECTS = { lost: X, kept: Check, note: Info };

export function Change({ from, to }) {
  return (
    <span className="confirm-change">
      <span className="confirm-change-from">{from}</span>
      <ArrowRight size={14} aria-label="changes to" />
      <strong>{to}</strong>
    </span>
  );
}

export default function ConfirmDialog({
  tone = 'danger', icon, eyebrow, title, description, details = [], effects = [], irreversible = false,
  confirmLabel, cancelLabel = 'Cancel', noteLabel, subdued = false, onConfirm, onDismiss,
}) {
  const ref = useRef(null);
  const id = useId();
  const { Icon: ToneIcon, button } = TONES[tone] ?? TONES.danger;
  const Icon = icon ?? ToneIcon;

  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  // Rendered into <body> so it can be opened from inside another form; its events stop here.
  return createPortal(
    <dialog className={`confirm-dialog tone-${tone}`} data-subdued={subdued || undefined} ref={ref}
      aria-labelledby={id} aria-describedby={description ? `${id}-description` : undefined}
      onCancel={(event) => { event.preventDefault(); onDismiss(); }}
      onClick={(event) => { if (event.target === ref.current) onDismiss(); }}>
      <form onSubmit={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onConfirm(event.currentTarget.elements.note?.value.trim() ?? '');
      }}>
        <header className="confirm-dialog-header">
          <span className="confirm-dialog-icon" aria-hidden="true"><Icon size={20} strokeWidth={2.2} /></span>
          <div className="confirm-dialog-heading">
            {eyebrow && <p className="confirm-dialog-eyebrow">{eyebrow}</p>}
            <h2 id={id}>{title}</h2>
          </div>
          {irreversible && <span className="confirm-dialog-flag">Can’t be undone</span>}
        </header>
        <div className="confirm-dialog-body">
          {description && <p className="confirm-dialog-description" id={`${id}-description`}>{description}</p>}
          {details.length > 0 && (
            <dl className="confirm-dialog-details">
              {details.map(([label, value]) => (
                <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
              ))}
            </dl>
          )}
          {effects.length > 0 && (
            <ul className="confirm-dialog-effects">
              {effects.map(([kind, text], index) => {
                const EffectIcon = EFFECTS[kind] ?? Info;
                return (
                  <li key={index} className={`is-${kind}`}>
                    <EffectIcon size={15} strokeWidth={2.4} aria-hidden="true" />
                    <span>
                      <span className="visually-hidden">{kind === 'lost' ? 'Removed: ' : kind === 'kept' ? 'Kept: ' : ''}</span>
                      {text}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
          {noteLabel && <label className="confirm-dialog-note">{noteLabel}<textarea name="note" rows={3} autoFocus /></label>}
        </div>
        <footer className="confirm-dialog-actions">
          <Button type="button" autoFocus={!noteLabel} onClick={onDismiss}>{cancelLabel}</Button>
          <Button type="submit" variant={button}>{confirmLabel}</Button>
        </footer>
      </form>
    </dialog>,
    document.body,
  );
}

// For pages: `const [confirmDialog, ask] = useConfirm();` renders {confirmDialog} once, then
// `ask({ title, details, effects, confirmLabel, ... }, () => doTheAction())` opens it and runs the
// action only after the person confirms.
export function useConfirm() {
  const [request, setRequest] = useState(null);
  const dialog = request && (
    <ConfirmDialog {...request.props}
      onDismiss={() => setRequest(null)}
      onConfirm={(note) => { setRequest(null); request.run(note); }} />
  );
  return [dialog, (props, run) => setRequest({ props, run })];
}
