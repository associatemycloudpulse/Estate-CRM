import { useState } from 'react';
import Form from 'react-bootstrap/Form';
import { FormField, Modal } from '@/components/ui';
import { stageShortName } from '@/features/leads/leadFormat';

/** Move many leads to one open stage. Won needs a booking and Lost needs a reason, so only open stages are offered. */
export function BulkStageModal({ count, lookups, onClose, onSubmit }) {
  const choices = lookups.stages.filter((s) => s.category === 'open');
  const [stageKey, setStageKey] = useState(choices[0]?.key ?? '');
  return (
    <Modal
      open
      title={`Change stage for ${count} lead${count === 1 ? '' : 's'}`}
      description="Leads that cannot move (for example archived or Won leads) are skipped and reported."
      onClose={onClose}
      onSubmit={() => onSubmit({ action: 'stage', stageKey })}
      submitText="Change stage"
      submitDisabled={!stageKey}
    >
      <FormField label="New stage" required>
        <Form.Select value={stageKey} onChange={(e) => setStageKey(e.target.value)} aria-label="New stage">
          {choices.map((s) => (
            <option key={s.key} value={s.key}>
              {stageShortName(lookups.stages, s.key)}
            </option>
          ))}
        </Form.Select>
      </FormField>
    </Modal>
  );
}

export function BulkPriorityModal({ count, onClose, onSubmit }) {
  const [priority, setPriority] = useState('hot');
  return (
    <Modal
      open
      title={`Set lead temperature for ${count} lead${count === 1 ? '' : 's'}`}
      onClose={onClose}
      onSubmit={() => onSubmit({ action: 'priority', priority })}
      submitText="Set temperature"
    >
      <FormField label="Lead temperature" required>
        <Form.Select value={priority} onChange={(e) => setPriority(e.target.value)} aria-label="New lead temperature">
          <option value="hot">Hot</option>
          <option value="warm">Warm</option>
          <option value="cold">Cold</option>
          <option value="not_assessed">Not assessed</option>
        </Form.Select>
      </FormField>
    </Modal>
  );
}

/** One readable sentence for a bulk result: "Updated 3 leads. 1 skipped: archived." */
export function describeBulkResult(verb, result) {
  const done = result.succeeded?.length ?? 0;
  const failed = result.failed ?? [];
  const base = `${verb} ${done} lead${done === 1 ? '' : 's'}.`;
  if (!failed.length) return base;
  const reasons = [...new Set(failed.map((f) => f.message))].slice(0, 2).join('; ');
  return `${base} ${failed.length} skipped: ${reasons}`;
}
