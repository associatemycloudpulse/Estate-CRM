import { useState } from 'react';
import Form from 'react-bootstrap/Form';
import { Button, ConfirmDialog, FormField, Modal } from '@/components/ui';
import { useBulkUpdateLeads } from '@/features/leads/hooks/useLeads';
import { stageShortName } from '@/features/leads/leadFormat';
import { useNotice } from '@/hooks/useNotice';
import { fieldErrorsFromApi } from '@/lib/api/query';

const PRIORITIES = [
  ['hot', 'Hot'],
  ['warm', 'Warm'],
  ['cold', 'Cold'],
  ['not_assessed', 'Not assessed'],
];

const count = (n) => `${n} lead${n === 1 ? '' : 's'}`;

/** A small form dialog that shows the server's refusal inside itself. */
function ChoiceModal({ title, description, submitText, onClose, validate, values, onSubmit, children }) {
  const [errors, setErrors] = useState({});

  async function handleSubmit() {
    const problems = validate?.() ?? {};
    setErrors(problems);
    if (Object.keys(problems).length) return;
    try {
      await onSubmit(values);
    } catch (error) {
      setErrors(fieldErrorsFromApi(error));
    }
  }

  return (
    <Modal open title={title} description={description} onClose={onClose} onSubmit={handleSubmit} submitText={submitText}>
      {errors._form ? (
        <div className="alert alert-danger" role="alert">
          {errors._form}
        </div>
      ) : null}
      {children(errors)}
    </Modal>
  );
}

/** "Won" and "Cancelled" are not offered: they follow the booking. A lost stage needs a reason. */
function BulkStageModal({ total, lookups, onClose, onSubmit }) {
  const choices = lookups.stages.filter((s) => s.category !== 'won' && s.category !== 'cancelled');
  const [stageKey, setStageKey] = useState('');
  const [lostReasonKey, setLostReasonKey] = useState('');
  const [lostNote, setLostNote] = useState('');
  const isLost = choices.find((s) => s.key === stageKey)?.category === 'lost';

  return (
    <ChoiceModal
      title={`Change stage of ${count(total)}`}
      description="A lead that cannot move to this stage is left as it is and listed afterwards."
      submitText="Move leads"
      onClose={onClose}
      onSubmit={onSubmit}
      values={{ stageKey, ...(isLost ? { lostReasonKey, lostNote: lostNote.trim() || undefined } : {}) }}
      validate={() => ({
        ...(stageKey ? {} : { stageKey: 'Choose a stage' }),
        ...(isLost && !lostReasonKey ? { lostReasonKey: 'Choose a reason' } : {}),
      })}
    >
      {(errors) => (
        <>
          <FormField label="New stage" required error={errors.stageKey}>
            <Form.Select value={stageKey} onChange={(e) => setStageKey(e.target.value)}>
              <option value="">Select a stage…</option>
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
        </>
      )}
    </ChoiceModal>
  );
}

function BulkPriorityModal({ total, onClose, onSubmit }) {
  const [priority, setPriority] = useState('');
  return (
    <ChoiceModal
      title={`Change temperature of ${count(total)}`}
      submitText="Update leads"
      onClose={onClose}
      onSubmit={onSubmit}
      values={{ priority }}
      validate={() => (priority ? {} : { priority: 'Choose a temperature' })}
    >
      {(errors) => (
        <FormField label="Temperature" required error={errors.priority}>
          <Form.Select value={priority} onChange={(e) => setPriority(e.target.value)}>
            <option value="">Select a temperature…</option>
            {PRIORITIES.map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </Form.Select>
        </FormField>
      )}
    </ChoiceModal>
  );
}

/**
 * The bar over the lead list for the ticked leads. Archived leads are read-only, so only Restore applies to them. The
 * server changes each lead on its own: those it refuses stay ticked and are listed here with the reason.
 */
export function LeadBulkActions({ leads, lookups, canUpdate, canArchive, onSelectionChange }) {
  const [dialog, setDialog] = useState(null); // 'archive' | 'restore' | 'stage' | 'priority'
  const [failed, setFailed] = useState([]);
  const bulk = useBulkUpdateLeads();
  const { show } = useNotice();

  const active = leads.filter((l) => !l.archivedAt);
  const archived = leads.filter((l) => l.archivedAt);
  const targets = dialog === 'restore' ? archived : active;

  async function run(action, extra, done) {
    setFailed([]);
    const names = new Map(targets.map((l) => [l.id, l.name]));
    const res = await bulk.mutateAsync({ action, leadIds: [...names.keys()], ...extra });
    const { succeeded, failed: refused } = res.data;
    setDialog(null);
    setFailed(refused.map((f) => ({ ...f, name: names.get(f.id) ?? 'Lead' })));
    onSelectionChange(refused.map((f) => f.id));
    if (succeeded.length) show(`${done} ${count(succeeded.length)}.`);
    if (refused.length) show(`${count(refused.length)} could not be changed.`, 'danger');
  }

  return (
    <>
      {leads.length ? (
        <div className="crm-leads-bulk" role="toolbar" aria-label="Bulk actions">
          <strong aria-live="polite">{count(leads.length)} selected</strong>
          {canUpdate && active.length ? (
            <>
              <Button size="sm" onClick={() => setDialog('stage')}>
                Change stage
              </Button>
              <Button size="sm" onClick={() => setDialog('priority')}>
                Change temperature
              </Button>
            </>
          ) : null}
          {canArchive && active.length ? (
            <Button size="sm" onClick={() => setDialog('archive')}>
              Archive
            </Button>
          ) : null}
          {canArchive && archived.length ? (
            <Button size="sm" onClick={() => setDialog('restore')}>
              Restore
            </Button>
          ) : null}
          <Button size="sm" variant="link" onClick={() => onSelectionChange([])}>
            Clear selection
          </Button>
        </div>
      ) : null}
      {failed.length ? (
        <div className="alert alert-warning alert-dismissible crm-flush" role="alert">
          <strong>Not changed:</strong>
          <ul className="crm-flush">
            {failed.map((f) => (
              <li key={f.id}>
                {f.name}: {f.message}
              </li>
            ))}
          </ul>
          <button type="button" className="btn-close" aria-label="Dismiss" onClick={() => setFailed([])} />
        </div>
      ) : null}
      {dialog === 'archive' ? (
        <ConfirmDialog
          title={`Archive ${count(active.length)}?`}
          description="Archived leads are hidden from the active list and become read-only. History is kept and you can restore them later."
          confirmText="Archive"
          onClose={() => setDialog(null)}
          onConfirm={() => run('archive', {}, 'Archived')}
        />
      ) : null}
      {dialog === 'restore' ? (
        <ConfirmDialog
          title={`Restore ${count(archived.length)}?`}
          description="The leads return to the active list."
          confirmText="Restore"
          onClose={() => setDialog(null)}
          onConfirm={() => run('restore', {}, 'Restored')}
        />
      ) : null}
      {dialog === 'stage' && lookups ? (
        <BulkStageModal total={active.length} lookups={lookups} onClose={() => setDialog(null)} onSubmit={(values) => run('stage', values, 'Moved')} />
      ) : null}
      {dialog === 'priority' ? (
        <BulkPriorityModal total={active.length} onClose={() => setDialog(null)} onSubmit={(values) => run('priority', values, 'Updated')} />
      ) : null}
    </>
  );
}
