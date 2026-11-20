import { useState } from 'react';
import Form from 'react-bootstrap/Form';
import { FormField, Modal } from '@/components/ui';
import { fieldErrorsFromApi } from '@/lib/api/query';
import { formatMoney, fromMinor, isPositiveAmount, toMinor } from '@/lib/utils/money';

const dateInput = (iso) => (iso ? String(iso).slice(0, 10) : '');

/** Add (or, with `instalment`, edit) a line of a booking's payment plan. `remainingMinor` is the room left in the plan. */
export function InstalmentModal({ instalment, remainingMinor, currency = 'INR', onClose, onSubmit }) {
  const [values, setValues] = useState({
    title: instalment?.title ?? '',
    amount: instalment ? fromMinor(instalment.amountMinor) : '',
    dueDate: dateInput(instalment?.dueDate),
  });
  const [errors, setErrors] = useState({});
  const set = (key) => (e) => setValues((v) => ({ ...v, [key]: e.target.value }));

  async function handleSubmit() {
    const found = {};
    if (values.title.trim().length < 2) found.title = 'Enter at least 2 characters';
    if (!isPositiveAmount(values.amount)) found.amountMinor = 'Enter an amount greater than zero';
    else if (remainingMinor != null && toMinor(values.amount) > remainingMinor) found.amountMinor = `Only ${formatMoney(remainingMinor, currency)} is left in the plan`;
    if (!values.dueDate) found.dueDate = 'Choose a due date';
    setErrors(found);
    if (Object.keys(found).length) return;
    try {
      await onSubmit({ title: values.title.trim(), amountMinor: toMinor(values.amount), dueDate: new Date(`${values.dueDate}T12:00:00`).toISOString() });
    } catch (error) {
      setErrors(fieldErrorsFromApi(error));
    }
  }

  return (
    <Modal
      open
      title={instalment ? 'Edit instalment' : 'Add instalment'}
      description={remainingMinor != null ? `Room left in the plan: ${formatMoney(remainingMinor, currency)}.` : undefined}
      onClose={onClose}
      onSubmit={handleSubmit}
      submitText={instalment ? 'Save changes' : 'Add instalment'}
    >
      {errors._form ? (
        <div className="alert alert-danger" role="alert">
          {errors._form}
        </div>
      ) : null}
      <FormField label="Title" required error={errors.title}>
        <Form.Control value={values.title} onChange={set('title')} placeholder="e.g. On agreement" />
      </FormField>
      <div className="crm-grid">
        <div className="crm-col-sm-6">
          <FormField label={`Amount (${currency})`} required error={errors.amountMinor} className="crm-form-field--flush">
            <Form.Control value={values.amount} onChange={set('amount')} inputMode="decimal" />
          </FormField>
        </div>
        <div className="crm-col-sm-6">
          <FormField label="Due date" required error={errors.dueDate} className="crm-form-field--flush">
            <Form.Control type="date" value={values.dueDate} onChange={set('dueDate')} />
          </FormField>
        </div>
      </div>
    </Modal>
  );
}
