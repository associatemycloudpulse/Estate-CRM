import { useState } from 'react';
import Form from 'react-bootstrap/Form';
import { FormField, Modal } from '@/components/ui';
import { fieldErrorsFromApi } from '@/lib/api/query';

/** Availability for automatic assignment and the most open leads the agent should hold. */
export function AvailabilityModal({ agent, onClose, onSubmit }) {
  const [available, setAvailable] = useState(agent.available);
  const [maxOpenLeads, setMax] = useState(agent.maxOpenLeads != null ? String(agent.maxOpenLeads) : '');
  const [errors, setErrors] = useState({});

  async function handleSubmit() {
    const n = maxOpenLeads === '' ? null : Number(maxOpenLeads);
    if (n !== null && (!Number.isInteger(n) || n < 0 || n > 10000)) {
      setErrors({ maxOpenLeads: 'Whole number from 0 to 10000' });
      return;
    }
    try {
      await onSubmit({ available, maxOpenLeads: n });
    } catch (error) {
      setErrors(fieldErrorsFromApi(error));
    }
  }

  return (
    <Modal open title={`Availability for ${agent.name}`} onClose={onClose} onSubmit={handleSubmit} submitText="Save">
      {errors._form ? (
        <div className="alert alert-danger" role="alert">
          {errors._form}
        </div>
      ) : null}
      <Form.Check
        type="switch"
        id="agent-available"
        className="crm-mb-3"
        label="Available for new leads"
        checked={available}
        onChange={(e) => setAvailable(e.target.checked)}
      />
      <FormField
        label="Capacity (max open leads)"
        optional
        error={errors.maxOpenLeads ?? errors.maxOpenLeads}
        help="Leave empty for no limit. Automatic assignment stops when this is reached."
      >
        <Form.Control value={maxOpenLeads} onChange={(e) => setMax(e.target.value)} inputMode="numeric" />
      </FormField>
    </Modal>
  );
}
