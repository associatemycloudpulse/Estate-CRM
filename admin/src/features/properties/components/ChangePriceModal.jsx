import { useState } from 'react';
import Form from 'react-bootstrap/Form';
import { FormField, Modal } from '@/components/ui';
import { fieldErrorsFromApi } from '@/lib/api/query';
import { amountPreview, fromMinor, isPositiveAmount, toMinor } from '@/lib/utils/money';

/** Sets a new list price. Every change is stored in the price history; existing bookings keep their price. */
export function ChangePriceModal({ property, currency = 'INR', onClose, onSubmit }) {
  const [price, setPrice] = useState(fromMinor(property.priceMinor));
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState({});

  async function handleSubmit() {
    if (!isPositiveAmount(price)) {
      setErrors({ priceMinor: 'Enter a price greater than zero' });
      return;
    }
    if (toMinor(price) === property.priceMinor) {
      setErrors({ priceMinor: 'This is the current price' });
      return;
    }
    try {
      await onSubmit({ priceMinor: toMinor(price), reason: reason.trim() || undefined });
    } catch (error) {
      setErrors(fieldErrorsFromApi(error));
    }
  }

  return (
    <Modal open title={`Change price: ${property.title}`} description="Bookings already made keep the price they were made at." onClose={onClose} onSubmit={handleSubmit} submitText="Update price">
      {errors._form ? (
        <div className="alert alert-danger" role="alert">
          {errors._form}
        </div>
      ) : null}
      <FormField label={`New price (${currency})`} preview={amountPreview(price, currency)} required error={errors.priceMinor}>
        <Form.Control value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" />
      </FormField>
      <FormField label="Reason" optional error={errors.reason}>
        <Form.Control value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} placeholder="e.g. Festive offer" />
      </FormField>
    </Modal>
  );
}
