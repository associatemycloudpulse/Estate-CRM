import { useState } from 'react';
import Form from 'react-bootstrap/Form';
import { FormField, Modal } from '@/components/ui';
import { useAgentWorkload } from '@/features/agents/hooks/useAgents';
import { OwnerPicker } from '@/features/leads/components/OwnerPicker';
import { fieldErrorsFromApi } from '@/lib/api/query';

/** Pick an owner (and optional reason) for one lead, or for `count` selected leads. */
export function AssignModal({ title, description, owners, currentOwnerId, onClose, onSubmit }) {
  const [ownerId, setOwnerId] = useState('');
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState({});
  const [warning, setWarning] = useState(null); // set when the server refused an unavailable / full agent
  const [confirmed, setConfirmed] = useState(false);
  const workload = useAgentWorkload(true);
  const byId = new Map((workload.data?.data.agents ?? []).map((a) => [a.id, a.workload]));

  async function handleSubmit() {
    if (!ownerId) {
      setErrors({ ownerId: 'Choose who should own this lead' });
      return;
    }
    if (warning && !confirmed) {
      setErrors({ _confirm: 'Tick the box to assign anyway' });
      return;
    }
    try {
      await onSubmit({ ownerId, reason: reason.trim() || undefined, ...(confirmed ? { allowUnavailable: true } : {}) });
    } catch (error) {
      if (error.code === 'AGENT_UNAVAILABLE') {
        setWarning(error.message.replace(/\s*Confirm to assign anyway\.?$/, ''));
        setConfirmed(false);
        setErrors({});
      } else {
        setErrors(fieldErrorsFromApi(error));
      }
    }
  }

  return (
    <Modal open title={title} description={description} onClose={onClose} onSubmit={handleSubmit} submitText="Assign">
      {errors._form ? (
        <div className="alert alert-danger" role="alert">
          {errors._form}
        </div>
      ) : null}
      <OwnerPicker
        label="Assign to"
        people={owners.filter((o) => o.id !== currentOwnerId)}
        workload={byId}
        value={ownerId}
        error={errors.ownerId}
        onChange={(id) => {
          setOwnerId(id);
          setErrors({});
          setWarning(null);
          setConfirmed(false);
        }}
      />
      {warning ? (
        <div className="alert alert-warning" role="alert">
          <div>{warning}.</div>
          <Form.Check
            type="checkbox"
            id="assign-anyway"
            className="crm-mt-2"
            label="Assign anyway"
            checked={confirmed}
            onChange={(e) => setConfirmed(e.target.checked)}
          />
          {errors._confirm ? <div className="crm-small crm-danger">{errors._confirm}</div> : null}
        </div>
      ) : null}
      <FormField label="Reason" optional error={errors.reason}>
        <Form.Control value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
      </FormField>
    </Modal>
  );
}
