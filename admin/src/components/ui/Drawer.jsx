import { useId } from 'react';
import Offcanvas from 'react-bootstrap/Offcanvas';
import Spinner from 'react-bootstrap/Spinner';
import { Button } from './Button';
import './Drawer.css';

/**
 * Side drawer (Offcanvas) with optional submit footer.
 */
export function Drawer({
  open,
  title,
  description,
  onClose,
  onSubmit,
  submitText = 'Save',
  cancelText = 'Cancel',
  submitting = false,
  loading = false,
  children,
  className = '',
}) {
  const titleId = useId();
  const locked = submitting || loading;
  const showFooter = typeof onSubmit === 'function';

  if (!open) return null;

  return (
    <Offcanvas
      show
      onHide={locked ? undefined : onClose}
      placement="end"
      className={`crm-drawer ${className}`}
      backdrop={locked ? 'static' : true}
      keyboard={!locked}
      enforceFocus={false}
      aria-labelledby={titleId}
    >
      <Offcanvas.Header closeButton={!locked}>
        <Offcanvas.Title id={titleId}>{title}</Offcanvas.Title>
      </Offcanvas.Header>
      <Offcanvas.Body className="crm-drawer__body">
        {description ? <p className="crm-drawer__desc">{description}</p> : null}
        <div className="crm-grow">
          {loading ? (
            <div className="crm-drawer__loading" role="status" aria-label="Loading">
              <Spinner animation="border" />
            </div>
          ) : (
            children
          )}
        </div>
        {showFooter ? (
          <div className="crm-drawer__footer">
            <Button variant="primary" onClick={onSubmit} loading={submitting} disabled={locked}>
              {submitText}
            </Button>
            <Button variant="default" onClick={onClose} disabled={locked}>
              {cancelText}
            </Button>
          </div>
        ) : null}
      </Offcanvas.Body>
    </Offcanvas>
  );
}
