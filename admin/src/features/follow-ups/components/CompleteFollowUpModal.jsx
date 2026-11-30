import { useState } from 'react';
import Form from 'react-bootstrap/Form';
import { DatePicker } from '@/components/forms/DatePicker';
import { FormField, Modal } from '@/components/ui';
import {
  FOLLOW_UP_OUTCOMES,
  FOLLOW_UP_PRIORITIES,
  FOLLOW_UP_TYPES,
  OUTCOMES_BY_TYPE,
  confirmsContact,
  defaultDueInput,
  isBefore,
  joinDateTime,
  todayInput,
} from '@/features/follow-ups/followUpFormat';
import { FollowUpErrorAlert } from '@/features/follow-ups/components/FollowUpErrorAlert';
import { fieldErrorsFromApi } from '@/lib/api/query';
import './FollowUpForms.css';

/** What the chosen outcome will do to the lead, in plain words. */
function outcomeHint(code, hasLead) {
  if (!hasLead) return 'This task is not linked to a lead, so nothing on a lead changes.';
  if (!code) return "No outcome chosen: the lead's contact dates stay as they are.";
  return confirmsContact(code)
    ? 'This confirms you reached the customer, so the lead’s last-contacted date is updated.'
    : 'Recorded as an attempt only. The lead is not marked as contacted.';
}

/** The outcome picker for a task of `type`: only the outcomes that make sense for it, plus a plain-language hint. */
export function OutcomeSelect({ type, value, onChange, hasLead, error }) {
  const codes = OUTCOMES_BY_TYPE[type] ?? OUTCOMES_BY_TYPE.task;
  return (
    <FormField label="Outcome" optional error={error} help={outcomeHint(value, hasLead)}>
      <Form.Select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Not recorded</option>
        {codes.map((code) => (
          <option key={code} value={code}>
            {FOLLOW_UP_OUTCOMES[code].label}
          </option>
        ))}
      </Form.Select>
    </FormField>
  );
}

/** Mark a follow-up done with an outcome, optionally scheduling the next step in the same action. */
export function CompleteFollowUpModal({ followUp, onClose, onSubmit }) {
  const [outcomeCode, setOutcomeCode] = useState('');
  const [comment, setComment] = useState('');
  const [scheduleNext, setScheduleNext] = useState(false);
  const [next, setNext] = useState(() => {
    const due = defaultDueInput();
    return { type: 'call', priority: 'normal', date: due.slice(0, 10), time: due.slice(11, 16) };
  });
  const [errors, setErrors] = useState({});
  const setNextField = (key) => (e) => setNext((n) => ({ ...n, [key]: e.target.value }));

  async function handleSubmit() {
    if (scheduleNext && !joinDateTime(next.date, next.time)) {
      setErrors({ nextDue: 'Choose a date and a time' });
      return;
    }
    if (scheduleNext && isBefore(next.date, todayInput())) {
      setErrors({ nextDue: 'The date cannot be in the past' });
      return;
    }
    const body = { ...(outcomeCode ? { outcomeCode } : {}), ...(comment.trim() ? { outcome: comment.trim() } : {}) };
    if (scheduleNext) body.next = { type: next.type, priority: next.priority, dueAt: joinDateTime(next.date, next.time) };
    try {
      await onSubmit(body);
    } catch (error) {
      setErrors(fieldErrorsFromApi(error));
    }
  }

  return (
    <Modal open title={`Complete: ${followUp.title}`} onClose={onClose} onSubmit={handleSubmit} submitText="Mark complete">
      <FollowUpErrorAlert errors={errors} onOpen={onClose} />
      <OutcomeSelect type={followUp.type} value={outcomeCode} onChange={setOutcomeCode} hasLead={Boolean(followUp.leadId)} error={errors.outcomeCode} />
      <FormField label="Comment" optional error={errors.outcome}>
        <Form.Control
          as="textarea"
          rows={3}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          maxLength={500}
          placeholder="What happened? What did the customer say?"
        />
      </FormField>
      <Form.Check
        type="checkbox"
        id="schedule-next"
        className="crm-followup__check"
        label="Schedule the next follow-up"
        checked={scheduleNext}
        onChange={(e) => setScheduleNext(e.target.checked)}
      />
      {scheduleNext ? (
        <div className="crm-form-grid">
          <div className="crm-span-6">
            <FormField label="Next type" className="crm-form-field--flush">
              <Form.Select value={next.type} onChange={setNextField('type')}>
                {FOLLOW_UP_TYPES.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </Form.Select>
            </FormField>
          </div>
          <div className="crm-span-6">
            <FormField label="Next priority" className="crm-form-field--flush">
              <Form.Select value={next.priority} onChange={setNextField('priority')}>
                {FOLLOW_UP_PRIORITIES.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </Form.Select>
            </FormField>
          </div>
          <div className="crm-span-6">
            <FormField label="Next due date" required error={errors.nextDue} className="crm-form-field--flush">
              <DatePicker value={next.date} min={todayInput()} onChange={(date) => setNextField('date')({ target: { value: date } })} />
            </FormField>
          </div>
          <div className="crm-span-6">
            <FormField label="Next due time" required className="crm-form-field--flush">
              <Form.Control type="time" value={next.time} onChange={setNextField('time')} />
            </FormField>
          </div>
        </div>
      ) : null}
    </Modal>
  );
}

/** Add or correct the outcome of a task that is already completed. */
export function EditOutcomeModal({ followUp, onClose, onSubmit }) {
  const [outcomeCode, setOutcomeCode] = useState(followUp.outcomeCode ?? '');
  const [comment, setComment] = useState(followUp.outcome ?? '');
  const [errors, setErrors] = useState({});

  async function handleSubmit() {
    const body = {};
    if (outcomeCode && outcomeCode !== followUp.outcomeCode) body.outcomeCode = outcomeCode;
    if (comment.trim() !== (followUp.outcome ?? '')) body.outcome = comment.trim();
    if (!Object.keys(body).length) {
      setErrors({ _form: 'Change the outcome or the comment first.' });
      return;
    }
    try {
      await onSubmit(body);
    } catch (error) {
      setErrors(fieldErrorsFromApi(error));
    }
  }

  return (
    <Modal open title="Update the outcome" onClose={onClose} onSubmit={handleSubmit} submitText="Save outcome">
      {errors._form ? (
        <div className="alert alert-danger" role="alert">
          {errors._form}
        </div>
      ) : null}
      <OutcomeSelect type={followUp.type} value={outcomeCode} onChange={setOutcomeCode} hasLead={Boolean(followUp.leadId)} error={errors.outcomeCode} />
      <FormField label="Comment" optional error={errors.outcome}>
        <Form.Control as="textarea" rows={3} value={comment} onChange={(e) => setComment(e.target.value)} maxLength={500} />
      </FormField>
    </Modal>
  );
}
