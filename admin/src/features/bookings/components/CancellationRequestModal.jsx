import { useState } from 'react';
import Form from 'react-bootstrap/Form';
import { FormField, Modal } from '@/components/ui';
import { fieldErrorsFromApi } from '@/lib/api/query';
import { amountPreview, exactMoney, fromMinor, toMinor } from '@/lib/utils/money';

/** Ask for a confirmed booking to be cancelled. A different person must approve it. */
export function CancellationRequestModal({ booking, currency = 'INR', onClose, onSubmit }) {
  const received = booking.totals.paidMinor - booking.totals.refundedMinor;
  const [reason, setReason] = useState('');
  const [refund, setRefund] = useState(fromMinor(received));
  const [errors, setErrors] = useState({});

  async function handleSubmit() {
    const found = {};
    if (reason.trim().length < 2) found.reason = 'Give a reason (at least 2 characters)';
    const minor = toMinor(refund);
    if (refund !== '' && (minor == null || minor < 0)) found.refundDueMinor = 'Enter a valid amount';
    else if (minor != null && minor > received) found.refundDueMinor = `The refund cannot exceed the ${exactMoney(received, currency)} received`;
    setErrors(found);
    if (Object.keys(found).length) return;
    try {
      await onSubmit({ reason: reason.trim(), refundDueMinor: minor ?? 0 });
    } catch (error) {
      setErrors(fieldErrorsFromApi(error));
    }
  }

  return (
    <Modal
      open
      title={`Request cancellation of ${booking.bookingCode}`}
      description="The unit stays booked and the lead stays Won until someone else approves the request."
      onClose={onClose}
      onSubmit={handleSubmit}
      submitText="Send request"
    >
      {errors._form ? (
        <div className="alert alert-danger" role="alert">
          {errors._form}
        </div>
      ) : null}
      <FormField label="Reason" required error={errors.reason}>
        <Form.Control as="textarea" rows={3} value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
      </FormField>
      <FormField label={`Refund to the buyer (${currency})`} preview={amountPreview(refund, currency)} help={`Received so far: ${exactMoney(received, currency)}.`} error={errors.refundDueMinor}>
        <Form.Control value={refund} onChange={(e) => setRefund(e.target.value)} inputMode="decimal" />
      </FormField>
    </Modal>
  );
}
