import { SquarePen, Trash2 } from 'lucide-react';
import Button from './Button.jsx';

// Square icon-only Edit / Delete for rows in lists and tables. The label is the accessible name and
// the hover tooltip, so it should say what is affected (for example "Delete CSEN 401").
const KINDS = {
  edit: { Icon: SquarePen, variant: 'secondary' },
  delete: { Icon: Trash2, variant: 'danger-outline' },
};

export default function IconButton({ kind, label, busy = false, ...props }) {
  const { Icon, variant } = KINDS[kind];
  return (
    <Button type="button" compact variant={variant} className="icon-action" aria-label={label} title={label}
      aria-busy={busy || undefined} {...props}>
      <Icon size={16} strokeWidth={2} aria-hidden="true" />
    </Button>
  );
}
