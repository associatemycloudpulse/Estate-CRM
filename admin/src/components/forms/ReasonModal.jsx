import { useState } from 'react';
import Form from 'react-bootstrap/Form';
import { FormField, Modal } from '@/components/ui';
import { fieldErrorsFromApi } from '@/lib/api/query';

/**
 * A confirmation that needs a written reason (cancel, reject, void, waive...).
 * `onSubmit(reason)` returns a promise; a thrown ApiError is shown inside the dialog.
 */
export function ReasonModal({ title, description, label = 'Reason', submitText = 'Confirm', danger = false, onClose, onSubmit }) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');

  async function handleSubmit() {
    if (reason.trim().length < 2) {
      setError('Give a reason (at least 2 characters)');
      return;
    }
    try {
      await onSubmit(reason.trim());
    } catch (err) {
      setError(fieldErrorsFromApi(err).reason ?? fieldErrorsFromApi(err)._form ?? err.message);
    }
  }

  return (
    <Modal open title={title} description={description} onClose={onClose} onSubmit={handleSubmit} submitText={submitText} className={danger ? 'crm-modal--danger' : ''}>
      <FormField label={label} required error={error}>
        <Form.Control as="textarea" rows={3} value={reason} maxLength={300} onChange={(e) => { setReason(e.target.value); setError(''); }} />
      </FormField>
    </Modal>
  );
}
