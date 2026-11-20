import { useId, useState } from 'react';
import BootstrapModal from 'react-bootstrap/Modal';
import { Button } from './Button';
import './Modal.css';

/**
 * App modal with optional async submit footer.
 */
export function Modal({
  open,
  title,
  description,
  onClose,
  onSubmit,
  submitText = 'Save',
  cancelText = 'Cancel',
  submitDisabled = false,
  footer,
  children,
  className = '',
  size,
  dialogClassName = '',
}) {
  const titleId = useId();
  const [submitting, setSubmitting] = useState(false);
  const locked = submitting;
  const showDefaultFooter = footer === undefined && typeof onSubmit === 'function';

  async function handleSubmit() {
    if (!onSubmit || submitDisabled || locked) return;
    setSubmitting(true);
    try {
      await onSubmit();
    } finally {
      setSubmitting(false);
    }
  }

  if (!open) return null;

  return (
    <BootstrapModal
      show
      size={size}
      onHide={locked ? undefined : onClose}
      backdrop={locked ? 'static' : true}
      keyboard={!locked}
      className={className}
      dialogClassName={dialogClassName}
      aria-labelledby={titleId}
      enforceFocus={false}
    >
      <BootstrapModal.Header closeButton={!locked}>
        <BootstrapModal.Title id={titleId}>{title}</BootstrapModal.Title>
      </BootstrapModal.Header>
      <BootstrapModal.Body>
        {description ? <p className="crm-modal__desc">{description}</p> : null}
        {children}
      </BootstrapModal.Body>
      {footer === null ? null : footer !== undefined ? (
        <BootstrapModal.Footer>{footer}</BootstrapModal.Footer>
      ) : showDefaultFooter ? (
        <BootstrapModal.Footer>
          <Button variant="default" onClick={onClose} disabled={locked}>
            {cancelText}
          </Button>
          <Button variant="primary" onClick={handleSubmit} loading={submitting} disabled={submitDisabled || locked}>
            {submitText}
          </Button>
        </BootstrapModal.Footer>
      ) : null}
    </BootstrapModal>
  );
}
