import { useState } from 'react';
import Form from 'react-bootstrap/Form';
import { FormField, Modal } from '@/components/ui';
import { offered } from '@/features/settings/crmOptions';
import { FOLLOW_UP_TYPES, defaultDueInput, fromLocalInput, nowInput, isBefore } from '@/features/follow-ups/followUpFormat';
import { fieldErrorsFromApi } from '@/lib/api/query';
import { formatDate } from '@/lib/utils/format';

export const INTEREST_LEVELS = [
  ['high', 'High'],
  ['medium', 'Medium'],
  ['low', 'Low'],
  ['none', 'Not interested'],
];

/**
 * Closes a visit with its outcome. Feedback, interest level and next step are required so the visit
 * leaves a useful record; scheduling the follow-up here saves the agent a second trip to the follow-ups page.
 */
export function CompleteVisitModal({ visit, mode = 'complete', onClose, onSubmit }) {
  const saved = visit.outcome;
  const editing = mode === 'feedback';
  const [values, setValues] = useState({
    attendees: editing && saved?.attendees != null ? String(saved.attendees) : '',
    feedback: editing ? (saved?.feedback ?? '') : '',
    objections: editing ? (saved?.objections ?? '') : '',
    interestLevel: editing ? (saved?.interestLevel ?? '') : '',
    nextStep: editing ? (saved?.nextStep ?? '') : '',
  });
  const [followUp, setFollowUp] = useState(false);
  const [fuType, setFuType] = useState('call');
  const [fuDue, setFuDue] = useState(defaultDueInput());
  // The customer came before the booked time: ask when it really happened (the booked time is kept).
  const [early] = useState(() => !editing && new Date(visit.scheduledAt) > new Date());
  const [visitedAt, setVisitedAt] = useState(() => nowInput());
  const [errors, setErrors] = useState({});
  const set = (key) => (e) => setValues((v) => ({ ...v, [key]: e.target.value }));

  async function handleSubmit() {
    const found = {};
    if (values.feedback.trim().length < 2) found['outcome.feedback'] = 'Record the customer feedback';
    if (!values.interestLevel) found['outcome.interestLevel'] = 'Choose the interest level';
    if (values.nextStep.trim().length < 2) found['outcome.nextStep'] = 'Record the next step';
    if (values.attendees !== '' && !(Number.isInteger(Number(values.attendees)) && Number(values.attendees) >= 0)) found['outcome.attendees'] = 'Whole number';
    if (followUp && !fromLocalInput(fuDue)) found.followUp = 'Choose a date and time';
    if (early && !fromLocalInput(visitedAt)) found.visitedAt = 'Enter when the customer visited';
    else if (early && visitedAt > nowInput()) found.visitedAt = 'The visit time cannot be in the future';
    setErrors(found);
    if (Object.keys(found).length) return;

    const outcome = {
      attendees: values.attendees === '' ? undefined : Number(values.attendees),
      feedback: values.feedback.trim(),
      objections: values.objections.trim() || undefined,
      interestLevel: values.interestLevel,
      nextStep: values.nextStep.trim(),
    };
    // Correcting feedback sends the outcome alone; completing a visit wraps it and may add a follow-up.
    const body = editing ? outcome : { outcome };
    if (followUp && !editing) body.followUp = { type: fuType, dueAt: fromLocalInput(fuDue) };
    if (early) body.visitedAt = fromLocalInput(visitedAt);
    try {
      await onSubmit(body);
    } catch (error) {
      setErrors(fieldErrorsFromApi(error));
    }
  }

  return (
    <Modal
      open
      title={editing ? `Feedback for ${visit.visitCode}` : `Complete ${visit.visitCode}`}
      description={`${visit.leadName} · ${visit.projectName ?? visit.propertyTitle ?? ''}`}
      onClose={onClose}
      onSubmit={handleSubmit}
      submitText={editing ? 'Save feedback' : 'Mark completed'}
    >
      {errors._form ? (
        <div className="alert alert-danger" role="alert">
          {errors._form}
        </div>
      ) : null}
      <div className="crm-grid">
        {early ? (
          <div className="crm-col-12">
            <div className="alert alert-warning" role="status">
              This visit is scheduled for {formatDate(visit.scheduledAt)}. If the customer has already visited, enter when it happened.
            </div>
            <FormField label="When did the visit happen?" required error={errors.visitedAt} className="crm-form-field--flush">
              <Form.Control type="datetime-local" value={visitedAt} max={nowInput()} onChange={(e) => setVisitedAt(e.target.value)} />
            </FormField>
          </div>
        ) : null}
        <div className="crm-col-sm-4">
          <FormField label="Attendees" optional error={errors['outcome.attendees']} className="crm-form-field--flush">
            <Form.Control value={values.attendees} onChange={set('attendees')} inputMode="numeric" />
          </FormField>
        </div>
        <div className="crm-col-sm-8">
          <FormField label="Interest level" required error={errors['outcome.interestLevel']} className="crm-form-field--flush">
            <Form.Select value={values.interestLevel} onChange={set('interestLevel')}>
              <option value="">Select…</option>
              {INTEREST_LEVELS.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </Form.Select>
          </FormField>
        </div>
        <div className="crm-col-12">
          <FormField label="Customer feedback" required error={errors['outcome.feedback']} className="crm-form-field--flush">
            <Form.Control as="textarea" rows={2} value={values.feedback} onChange={set('feedback')} maxLength={1000} />
          </FormField>
        </div>
        <div className="crm-col-12">
          <FormField label="Objections" optional className="crm-form-field--flush">
            <Form.Control value={values.objections} onChange={set('objections')} maxLength={1000} />
          </FormField>
        </div>
        <div className="crm-col-12">
          <FormField label="Next step" required error={errors['outcome.nextStep']} className="crm-form-field--flush">
            <Form.Control value={values.nextStep} onChange={set('nextStep')} maxLength={500} />
          </FormField>
        </div>
        {editing ? null : (
          <div className="crm-col-12">
            <Form.Check type="checkbox" id="visit-followup" label="Schedule a follow-up" checked={followUp} onChange={(e) => setFollowUp(e.target.checked)} />
          </div>
        )}
        {followUp && !editing ? (
          <>
            <div className="crm-col-sm-5">
              <FormField label="Type" className="crm-form-field--flush">
                <Form.Select value={fuType} onChange={(e) => setFuType(e.target.value)}>
                  {offered(FOLLOW_UP_TYPES, 'followUp', fuType).map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </Form.Select>
              </FormField>
            </div>
            <div className="crm-col-sm-7">
              <FormField label="Due" required error={errors.followUp} className="crm-form-field--flush">
                <Form.Control type="datetime-local" value={fuDue} min={nowInput()} onChange={(e) => !isBefore(e.target.value, nowInput()) && setFuDue(e.target.value)} />
              </FormField>
            </div>
          </>
        ) : null}
      </div>
    </Modal>
  );
}
