import { useState } from 'react';
import Form from 'react-bootstrap/Form';
import { DatePicker } from '@/components/forms/DatePicker';
import { FormField, Modal } from '@/components/ui';
import { fieldErrorsFromApi } from '@/lib/api/query';
import { toIsoDate } from '@/lib/utils/format';
import { paidDateRule, useMayBackDate } from '@/features/payments/dateRules';
import { amountPreview, exactMoney, fromMinor, isPositiveAmount, toMinor } from '@/lib/utils/money';

export const PAYMENT_MODES = [
  ['upi', 'UPI'],
  ['bank_transfer', 'Bank transfer'],
  ['cheque', 'Cheque'],
  ['card', 'Card'],
  ['cash', 'Cash'],
  ['gateway', 'Payment gateway'],
];
export const modeLabel = (v) => PAYMENT_MODES.find(([k]) => k === v)?.[1] ?? v;

const today = () => toIsoDate(new Date());

/** Record money received (`kind="payment"`) or paid back (`kind="refund"`) against one instalment. */
export function TransactionModal({ instalment, bookingDate, kind = 'payment', currency = 'INR', onClose, onSubmit }) {
  const isRefund = kind === 'refund';
  const dates = paidDateRule({ backDating: useMayBackDate(), bookingDate });
  const net = instalment.paidMinor - instalment.refundedMinor;
  const limit = isRefund ? net : instalment.amountMinor - net;
  const [values, setValues] = useState({ amount: fromMinor(limit), paidAt: today(), mode: 'upi', referenceNo: '', note: '' });
  const [errors, setErrors] = useState({});
  const set = (key) => (e) => setValues((v) => ({ ...v, [key]: e.target.value }));

  async function handleSubmit() {
    const found = {};
    if (!isPositiveAmount(values.amount)) found.amountMinor = 'Enter an amount greater than zero';
    else if (toMinor(values.amount) > limit) found.amountMinor = isRefund ? `A refund cannot exceed the ${exactMoney(limit, currency)} received` : `Only ${exactMoney(limit, currency)} is still due`;
    if (!values.paidAt) found.paidAt = 'Choose a date';
    else if (values.paidAt > today()) found.paidAt = 'The date cannot be in the future';
    else if (dates.min && values.paidAt < dates.min) found.paidAt = 'The date cannot be earlier than the booking date';
    if (values.mode !== 'cash' && !values.referenceNo.trim()) found.referenceNo = 'Enter the transaction reference (not needed for cash)';
    setErrors(found);
    if (Object.keys(found).length) return;
    try {
      await onSubmit({
        kind,
        amountMinor: toMinor(values.amount),
        paidAt: (values.paidAt === today() ? new Date() : new Date(`${values.paidAt}T12:00:00`)).toISOString(),
        mode: values.mode,
        referenceNo: values.referenceNo.trim() || undefined,
        note: values.note.trim() || undefined,
      });
    } catch (error) {
      setErrors(fieldErrorsFromApi(error));
    }
  }

  return (
    <Modal
      open
      size="lg"
      title={`${isRefund ? 'Record refund' : 'Record payment'}: ${instalment.title}`}
      description={isRefund ? `Received so far: ${exactMoney(net, currency)}.` : `Balance due: ${exactMoney(limit, currency)}.`}
      onClose={onClose}
      onSubmit={handleSubmit}
      submitText={isRefund ? 'Record refund' : 'Record payment'}
    >
      {errors._form ? (
        <div className="alert alert-danger" role="alert">
          {errors._form}
        </div>
      ) : null}
      <div className="crm-grid">
        <div className="crm-col-sm-6">
          <FormField label={`Amount (${currency})`} preview={amountPreview(values.amount, currency)} required error={errors.amountMinor} className="crm-form-field--flush">
            <Form.Control value={values.amount} onChange={set('amount')} inputMode="decimal" />
          </FormField>
        </div>
        <div className="crm-col-sm-6">
          <FormField label={isRefund ? 'Paid back on' : 'Received on'} required error={errors.paidAt} className="crm-form-field--flush">
            <DatePicker value={values.paidAt} min={dates.min} max={dates.max} onChange={(paidAt) => setValues((v) => ({ ...v, paidAt }))} />
          </FormField>
        </div>
        <div className="crm-col-sm-6">
          <FormField label="Mode" className="crm-form-field--flush">
            <Form.Select value={values.mode} onChange={set('mode')}>
              {PAYMENT_MODES.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </Form.Select>
          </FormField>
        </div>
        <div className="crm-col-sm-6">
          <FormField label="Reference no." required={values.mode !== 'cash'} optional={values.mode === 'cash'} error={errors.referenceNo} className="crm-form-field--flush">
            <Form.Control value={values.referenceNo} onChange={set('referenceNo')} />
          </FormField>
        </div>
        <div className="crm-col-12">
          <FormField label="Note" optional className="crm-form-field--flush">
            <Form.Control value={values.note} onChange={set('note')} maxLength={300} />
          </FormField>
        </div>
      </div>
    </Modal>
  );
}
