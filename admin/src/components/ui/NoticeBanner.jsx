import Alert from 'react-bootstrap/Alert';

/** Renders the `notice` from `useNotice()` (success/danger), dismissible. */
import './NoticeBanner.css';

export function NoticeBanner({ notice, onClose }) {
  if (!notice) return null;
  return (
    <Alert
      variant={notice.variant}
      dismissible
      onClose={onClose}
      role={notice.variant === 'danger' ? 'alert' : 'status'}
      className="crm-notice"
    >
      {notice.message}
    </Alert>
  );
}
