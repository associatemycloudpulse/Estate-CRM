import { useState } from 'react';
import Form from 'react-bootstrap/Form';
import { DatePicker } from '@/components/forms/DatePicker';
import { FormField, Modal } from '@/components/ui';
import { isBefore, joinDateTime, splitDateTime, todayInput } from '@/features/follow-ups/followUpFormat';
import { FollowUpErrorAlert } from '@/features/follow-ups/components/FollowUpErrorAlert';
import { fieldErrorsFromApi } from '@/lib/api/query';
import { formatDate } from '@/lib/utils/format';
import './FollowUpForms.css';

/** Move a pending task to another date and time, with an optional reason that goes into its history. */
export function RescheduleModal({ followUp, onClose, onSubmit }) {
  const current = splitDateTime(followUp.dueAt);
  // A card dropped on the board arrives with the day it was dropped on (`preset`); otherwise the current one shows.
  const [date, setDate] = useState(followUp.preset?.date ?? current.date);
  const [time, setTime] = useState(followUp.preset?.time ?? current.time);
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState({});

  async function handleSubmit() {
    const dueAt = joinDateTime(date, time);
    if (!dueAt) return setErrors({ dueAt: 'Choose a date and a time' });
    if (date !== current.date && isBefore(date, todayInput())) return setErrors({ dueAt: 'The date cannot be in the past' });
    if (dueAt === new Date(followUp.dueAt).toISOString()) return setErrors({ dueAt: 'Choose a different date or time' });
    try {
      await onSubmit({ dueAt, ...(reason.trim() ? { reason: reason.trim() } : {}) });
    } catch (error) {
      setErrors(fieldErrorsFromApi(error));
    }
    return undefined;
  }

  return (
    <Modal
      open
      title={`Reschedule: ${followUp.title}`}
      description={`Currently due ${formatDate(followUp.dueAt)}. Reminders move with it.`}
      onClose={onClose}
      onSubmit={handleSubmit}
      submitText="Reschedule"
    >
      <FollowUpErrorAlert errors={errors} onOpen={onClose} />
      <div className="crm-form-grid">
        <div className="crm-span-6">
          <FormField label="New date" required error={errors.dueAt} className="crm-form-field--flush">
            <DatePicker value={date} min={todayInput()} onChange={setDate} />
          </FormField>
        </div>
        <div className="crm-span-6">
          <FormField label="New time" required className="crm-form-field--flush">
            <Form.Control type="time" value={time} onChange={(e) => setTime(e.target.value)} />
          </FormField>
        </div>
      </div>
      <div className="crm-followup__title">
        <FormField label="Reason" optional error={errors.reason}>
          <Form.Control as="textarea" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="For example: customer is travelling" />
        </FormField>
      </div>
    </Modal>
  );
}

/** Cancel a pending task, with an optional reason that goes into its history. */
export function CancelFollowUpModal({ followUp, onClose, onSubmit }) {
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState({});

  async function handleSubmit() {
    try {
      await onSubmit(reason.trim() || undefined);
    } catch (error) {
      setErrors(fieldErrorsFromApi(error));
    }
  }

  return (
    <Modal
      open
      title={`Cancel “${followUp.title}”?`}
      description="It will no longer remind anyone. The history is kept."
      onClose={onClose}
      onSubmit={handleSubmit}
      submitText="Cancel follow-up"
      cancelText="Keep it"
    >
      {errors._form ? (
        <div className="alert alert-danger" role="alert">
          {errors._form}
        </div>
      ) : null}
      <FormField label="Reason" optional error={errors.reason}>
        <Form.Control as="textarea" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
      </FormField>
    </Modal>
  );
}
