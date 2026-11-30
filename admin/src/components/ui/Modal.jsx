import { useId, useRef, useState } from 'react';
import BootstrapModal from 'react-bootstrap/Modal';
import { Button } from './Button';
import './Modal.css';

/**
 * App modal with optional async submit footer. A dialog with nothing to fill in is a yes / no question: it is shown
 * small, asks "Are you sure?" and has no × (Cancel and Escape close it). `confirm` forces that look on or off.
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
  submitVariant = 'primary',
  closeButton = true,
  footer,
  children,
  className = '',
  size,
  dialogClassName = '',
  confirm,
}) {
  const titleId = useId();
  const [submitting, setSubmitting] = useState(false);
  const locked = submitting;
  const inFlight = useRef(false); // blocks a second submit before the button has re-rendered as disabled
  const showDefaultFooter = footer === undefined && typeof onSubmit === 'function';
  const question = confirm ?? (showDefaultFooter && children == null);

  async function handleSubmit() {
    if (!onSubmit || submitDisabled || inFlight.current) return;
    inFlight.current = true;
    setSubmitting(true);
    try {
      await onSubmit();
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  }

  if (!open) return null;

  return (
    <BootstrapModal
      show
      centered
      size={size}
      onHide={locked ? undefined : onClose}
      backdrop={locked ? 'static' : true}
      keyboard={!locked}
      className={className}
      dialogClassName={question ? `${dialogClassName} crm-modal__confirm`.trim() : dialogClassName}
      aria-labelledby={titleId}
      enforceFocus={false}
    >
      <BootstrapModal.Header closeButton={closeButton && !question && !locked}>
        <BootstrapModal.Title id={titleId}>{title}</BootstrapModal.Title>
      </BootstrapModal.Header>
      <BootstrapModal.Body>
        {description || question ? (
          <p className="crm-modal__desc">
            {question ? <strong className="crm-modal__sure">Are you sure?</strong> : null}
            {description}
          </p>
        ) : null}
        {children}
      </BootstrapModal.Body>
      {footer === null ? null : footer !== undefined ? (
        <BootstrapModal.Footer>{footer}</BootstrapModal.Footer>
      ) : showDefaultFooter ? (
        <BootstrapModal.Footer>
          <Button variant={submitVariant} onClick={handleSubmit} loading={submitting} disabled={submitDisabled || locked}>
            {submitText}
          </Button>
          <Button variant="default" onClick={onClose} disabled={locked}>
            {cancelText}
          </Button>
        </BootstrapModal.Footer>
      ) : null}
    </BootstrapModal>
  );
}
