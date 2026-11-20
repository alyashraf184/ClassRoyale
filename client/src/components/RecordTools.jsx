import { ArrowRight, ChevronDown } from 'lucide-react';
import Button from './Button.jsx';

export default function RecordTools({ groups }) {
  return <div className="record-tools" aria-label="Student record tools" role="group">
    {groups.map(([name, links]) => <details key={name}>
      <summary>{name}<ChevronDown aria-hidden="true" size={16} /></summary>
      <div className="record-tool-links">
        {links.map(([label, action]) => <Button key={label} variant="quiet" onClick={action}>
          {label}<ArrowRight aria-hidden="true" size={15} />
        </Button>)}
      </div>
    </details>)}
  </div>;
}
