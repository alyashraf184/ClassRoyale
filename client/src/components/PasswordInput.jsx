import { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';

export default function PasswordInput({ id, ...props }) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="password-field">
      <input {...props} id={id} type={visible ? 'text' : 'password'} />
      <button
        className="password-visibility"
        type="button"
        aria-label={`${visible ? 'Hide' : 'Show'} ${id === 'confirm-password' ? 'confirmed password' : id === 'new-password' ? 'new password' : 'password'}`}
        aria-controls={id}
        aria-pressed={visible}
        disabled={props.disabled}
        onClick={() => setVisible((current) => !current)}
      >
        {visible ? <EyeOff size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}
        <span>{visible ? 'Hide' : 'Show'}</span>
      </button>
    </div>
  );
}
