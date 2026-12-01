import { useState } from 'react';
import Form from 'react-bootstrap/Form';
import { FormField } from '../forms/FormField';
import { Modal } from './Modal';

/**
 * Edit the text of an existing note. `onSave(text)` may be async: the dialog closes when it succeeds and shows the
 * error inside the dialog when it throws.
 */
export function NoteEditModal({ initialText, maxLength = 2000, onSave, onClose }) {
  const [text, setText] = useState(initialText);
  const [error, setError] = useState('');

  async function submit() {
    if (!text.trim()) {
      setError('Write something first');
      return;
    }
    // Saving the same words would only mark the note as edited: ask for a change (spaces at the ends do not count).
    if (text.trim() === initialText.trim()) {
      setError('Change the note before saving');
      return;
    }
    setError('');
    try {
      await onSave(text.trim());
      onClose();
    } catch (err) {
      setError(err?.message || 'Could not save the note');
    }
  }

  return (
    <Modal open title="Edit note" onClose={onClose} onSubmit={submit} submitText="Save note">
      <FormField label="Note" required error={error}>
        <Form.Control
          as="textarea"
          rows={4}
          value={text}
          maxLength={maxLength}
          onChange={(e) => {
            setText(e.target.value);
            setError('');
          }}
        />
      </FormField>
    </Modal>
  );
}
