import { useState } from 'react';
import { FormField, Modal } from '@/components/ui';
import { FollowUpFields } from '@/features/follow-ups/components/FollowUpFields';
import { buildBody, initialValues, validate } from '@/features/follow-ups/followUpForm';
import { LeadPicker } from '@/components/forms/LeadPicker';
import { FollowUpErrorAlert } from '@/features/follow-ups/components/FollowUpErrorAlert';
import { fieldErrorsFromApi } from '@/lib/api/query';
import './FollowUpForms.css';

/**
 * Quick create (with a fixed `lead`, or a lead picker) or edit of a follow-up in a dialog.
 * The full page is pages/follow-ups/FollowUpFormPage.jsx; both use the same fields and rules.
 */
export function FollowUpFormModal({ mode = 'create', followUp, lead, onClose, onSubmit }) {
  const [picked, setPicked] = useState(lead ?? null);
  const [values, setValues] = useState(() => initialValues(followUp));
  const [errors, setErrors] = useState({});
  const set = (key) => (event) => setValues((v) => ({ ...v, [key]: event.target.value }));

  async function handleSubmit() {
    const found = validate(values, { mode, followUp, lead: picked });
    setErrors(found);
    if (Object.keys(found).length) return;
    try {
      await onSubmit(buildBody(values, { mode, followUp, lead: picked }));
    } catch (error) {
      setErrors(fieldErrorsFromApi(error));
    }
  }

  return (
    <Modal
      open
      title={mode === 'create' ? 'New follow-up' : 'Edit follow-up'}
      onClose={onClose}
      onSubmit={handleSubmit}
      submitText={mode === 'create' ? 'Schedule' : 'Save changes'}
    >
      <FollowUpErrorAlert errors={errors} onOpen={onClose} />
      {mode === 'create' ? (
        <FormField label="Lead" required={values.type !== 'task'} optional={values.type === 'task'} group error={!picked ? errors.leadId : undefined}>
          {() => <LeadPicker value={picked} onChange={setPicked} />}
        </FormField>
      ) : null}
      <FollowUpFields
        values={values}
        errors={errors}
        set={set}
        leadId={mode === 'edit' ? followUp.leadId : picked?.id}
        current={mode === 'edit' ? { id: followUp.ownerId, name: followUp.ownerName } : undefined}
      />
    </Modal>
  );
}
