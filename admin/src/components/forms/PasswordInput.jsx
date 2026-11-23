import { useEffect, useState } from 'react';
import Form from 'react-bootstrap/Form';
import './PasswordInput.css';

function EyeIcon({ open }) {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" />
      <circle cx="12" cy="12" r="3" />
      {open ? null : <path d="M4 4l16 16" />}
    </svg>
  );
}

/**
 * Password field with a "hold to reveal" eye. The password is visible only while the eye is pressed (mouse, touch, pen, or
 * Space/Enter held); releasing, moving away, losing focus or switching tabs hides it again.
 */
export function PasswordInput({ className = '', wrapperClassName = '', ...props }) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!visible) return undefined;
    const hide = () => setVisible(false);
    window.addEventListener('pointerup', hide);
    window.addEventListener('pointercancel', hide);
    window.addEventListener('blur', hide);
    return () => {
      window.removeEventListener('pointerup', hide);
      window.removeEventListener('pointercancel', hide);
      window.removeEventListener('blur', hide);
    };
  }, [visible]);

  const isActivationKey = (event) => event.key === ' ' || event.key === 'Enter';

  return (
    <div className={`crm-password ${wrapperClassName}`.trim()}>
      <Form.Control {...props} type={visible ? 'text' : 'password'} className={`crm-password__input ${className}`.trim()} />
      <button
        type="button"
        className={`crm-password__eye${visible ? ' is-active' : ''}`}
        aria-label="Hold to reveal"
        title="Hold to reveal"
        onPointerDown={(event) => {
          event.preventDefault(); // keep focus in the field
          setVisible(true);
        }}
        onPointerLeave={() => setVisible(false)}
        onContextMenu={(event) => event.preventDefault()}
        onKeyDown={(event) => {
          if (isActivationKey(event)) {
            event.preventDefault();
            setVisible(true);
          }
        }}
        onKeyUp={(event) => {
          if (isActivationKey(event)) setVisible(false);
        }}
        onBlur={() => setVisible(false)}
      >
        <EyeIcon open={visible} />
      </button>
    </div>
  );
}
