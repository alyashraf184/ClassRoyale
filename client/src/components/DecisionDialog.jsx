import { useId, useLayoutEffect, useRef } from 'react';
import Button from './Button.jsx';

export default function DecisionDialog({ title, description, confirmLabel, cancelLabel = 'Cancel',
  noteLabel, variant = 'danger', onConfirm, onDismiss }) {
  const ref = useRef(null);
  const id = useId();

  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return <dialog className="decision-dialog" ref={ref}
    aria-labelledby={id} aria-describedby={`${id}-description`}
    onCancel={(event) => { event.preventDefault(); onDismiss(); }}>
    <form onSubmit={(event) => {
      event.preventDefault();
      const note = event.currentTarget.elements.note?.value.trim() ?? '';
      onConfirm(note);
    }}>
      <h2 id={id}>{title}</h2>
      <p id={`${id}-description`}>{description}</p>
      {noteLabel && <label>{noteLabel}<textarea name="note" rows={3} autoFocus /></label>}
      <div className="decision-actions">
        <Button autoFocus={!noteLabel} onClick={onDismiss}>{cancelLabel}</Button>
        <Button type="submit" variant={variant}>{confirmLabel}</Button>
      </div>
    </form>
  </dialog>;
}
