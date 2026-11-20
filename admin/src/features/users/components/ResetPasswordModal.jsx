import { useState } from 'react';
import Form from 'react-bootstrap/Form';
import { FormField, Modal } from '@/components/ui';
import { fieldErrorsFromApi } from '@/lib/api/query';

export function ResetPasswordModal({ user, onClose, onSubmit }) {
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState({});

  async function handleSubmit() {
    if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
      setErrors({ password: 'At least 8 characters with a letter and a number' });
      return;
    }
    try {
      await onSubmit(password);
    } catch (error) {
      setErrors(fieldErrorsFromApi(error));
    }
  }

  return (
    <Modal
      open
      title={`Reset password for ${user.name}`}
      description="This signs the user out everywhere. They must use the new password."
      onClose={onClose}
      onSubmit={handleSubmit}
      submitText="Reset password"
    >
      {errors._form ? (
        <div className="alert alert-danger" role="alert">
          {errors._form}
        </div>
      ) : null}
      <FormField label="New password" required error={errors.password}>
        <Form.Control
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="new-password"
        />
      </FormField>
    </Modal>
  );
}
