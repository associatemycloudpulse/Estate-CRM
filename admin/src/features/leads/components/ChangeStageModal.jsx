import { useState } from 'react';
import Form from 'react-bootstrap/Form';
import { FormField, Modal } from '@/components/ui';
import { stageAllows, stageShortName } from '@/features/leads/leadFormat';
import { fieldErrorsFromApi } from '@/lib/api/query';

/**
 * Move a lead to another stage. "Won" and "Cancelled" are not offered: they follow the booking. A stage may also limit
 * where a lead can go next, and only those stages are listed.
 * Choosing a Lost stage requires a reason.
 */
export function ChangeStageModal({ lead, lookups, initialStageKey, onClose, onSubmit }) {
  const choices = lookups.stages.filter(
    (s) => s.category !== 'won' && s.category !== 'cancelled' && s.key !== lead.stageKey && stageAllows(lookups.stages, lead.stageKey, s.key),
  );
  const [stageKey, setStageKey] = useState(
    choices.some((s) => s.key === initialStageKey) ? initialStageKey : (choices[0]?.key ?? ''),
  );
  const [lostReasonKey, setLostReasonKey] = useState('');
  const [lostNote, setLostNote] = useState('');
  const [errors, setErrors] = useState({});

  const target = lookups.stages.find((s) => s.key === stageKey);
  const isLost = target?.category === 'lost';

  async function handleSubmit() {
    if (!stageKey) {
      setErrors({ stageKey: 'Choose a stage' });
      return;
    }
    if (isLost && !lostReasonKey) {
      setErrors({ lostReasonKey: 'Choose a reason' });
      return;
    }
    try {
      await onSubmit({
        stageKey,
        ...(isLost ? { lostReasonKey, lostNote: lostNote.trim() || undefined } : {}),
      });
    } catch (error) {
      setErrors(fieldErrorsFromApi(error));
    }
  }

  return (
    <Modal
      open
      title="Change stage"
      description="A lead is marked Won automatically when its booking is confirmed."
      onClose={onClose}
      onSubmit={handleSubmit}
      submitText="Move lead"
    >
      {errors._form ? (
        <div className="alert alert-danger" role="alert">
          {errors._form}
        </div>
      ) : null}
      <FormField label="New stage" required error={errors.stageKey}>
        <Form.Select value={stageKey} onChange={(e) => setStageKey(e.target.value)}>
          {choices.map((s) => (
            <option key={s.key} value={s.key}>
              {stageShortName(lookups.stages, s.key)}
            </option>
          ))}
        </Form.Select>
      </FormField>
      {isLost ? (
        <>
          <FormField label="Lost reason" required error={errors.lostReasonKey}>
            <Form.Select value={lostReasonKey} onChange={(e) => setLostReasonKey(e.target.value)}>
              <option value="">Select a reason…</option>
              {lookups.lostReasons.map((r) => (
                <option key={r.key} value={r.key}>
                  {r.label}
                </option>
              ))}
            </Form.Select>
          </FormField>
          <FormField label="Note" optional error={errors.lostNote}>
            <Form.Control as="textarea" rows={2} value={lostNote} onChange={(e) => setLostNote(e.target.value)} maxLength={500} />
          </FormField>
        </>
      ) : null}
    </Modal>
  );
}
