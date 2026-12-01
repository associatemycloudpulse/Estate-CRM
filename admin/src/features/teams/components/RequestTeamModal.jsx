import { useState } from 'react';
import Form from 'react-bootstrap/Form';
import { FormField, Modal } from '@/components/ui';
import { useRequestTeam } from '@/features/teams/hooks/useTeams';
import { fieldErrorsFromApi } from '@/lib/api/query';

/** A team leader asks for a new team. Nothing is created until an Admin approves. Mount only while open. */
export function RequestTeamModal({ onClose, onSent }) {
  const [values, setValues] = useState({ name: '', description: '' });
  const [errors, setErrors] = useState({});
  const request = useRequestTeam();
  const set = (key) => (event) => setValues((v) => ({ ...v, [key]: event.target.value }));

  async function handleSubmit() {
    const name = values.name.trim();
    if (name.length < 2) {
      setErrors({ name: 'Enter at least 2 characters' });
      return;
    }
    setErrors({});
    try {
      await request.mutateAsync({ name, description: values.description.trim() || undefined });
      onSent();
    } catch (error) {
      setErrors(fieldErrorsFromApi(error));
    }
  }

  return (
    <Modal
      open
      title="Request a new team"
      description="An Admin reviews the request. Once approved, you become the team's manager."
      onClose={onClose}
      onSubmit={handleSubmit}
      submitText="Send request"
    >
      {errors._form ? (
        <div className="alert alert-danger" role="alert">
          {errors._form}
        </div>
      ) : null}
      <FormField label="Team name" required error={errors.name}>
        <Form.Control value={values.name} onChange={set('name')} maxLength={80} autoComplete="off" />
      </FormField>
      <FormField label="Description" optional error={errors.description}>
        <Form.Control as="textarea" rows={2} maxLength={300} value={values.description} onChange={set('description')} />
      </FormField>
    </Modal>
  );
}
