import { useState } from 'react';
import { Modal } from './Modal';

/**
 * "Are you sure?" dialog for actions that change or remove something.
 * `onConfirm` may be async: the dialog stays open with a spinner while it runs, closes when it succeeds, and shows
 * the error message inside the dialog when it throws (so a failed delete is never silent).
 * `danger` styles the confirm button as destructive.
 */
export function ConfirmDialog({ open = true, title, description, confirmText = 'Confirm', cancelText = 'Cancel', danger = false, onConfirm, onClose }) {
  const [error, setError] = useState('');

  async function handleConfirm() {
    setError('');
    try {
      await onConfirm();
      onClose?.();
    } catch (err) {
      setError(err?.message || 'Something went wrong. Try again.');
    }
  }

  return (
    <Modal
      open={open}
      title={title}
      description={description}
      confirm
      submitText={confirmText}
      cancelText={cancelText}
      className={danger ? 'crm-modal--danger' : ''}
      submitVariant={danger ? 'danger' : 'primary'}
      onClose={onClose}
      onSubmit={handleConfirm}
    >
      {error ? (
        <div className="alert alert-danger crm-flush" role="alert">
          {error}
        </div>
      ) : null}
    </Modal>
  );
}
