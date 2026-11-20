import { useMemo, useState } from 'react';
import Form from 'react-bootstrap/Form';
import { FormField, Modal } from '@/components/ui';
import { PermissionMatrix } from '@/features/roles/components/PermissionMatrix';
import { fieldErrorsFromApi } from '@/lib/api/query';

/**
 * Choose what to take away from one person. The matrix shows what they MAY do: untick a permission to deny it. Read-only
 * keeps only viewing. Saving replaces any earlier restriction on that person.
 */
export function RestrictModal({ person, groups, onClose, onSubmit }) {
  const allKeys = useMemo(() => groups.flatMap((g) => g.keys), [groups]);
  const [allowed, setAllowed] = useState(() => new Set(allKeys.filter((k) => !person.restrictions.deniedPermissions.includes(k))));
  const [readOnly, setReadOnly] = useState(person.restrictions.readOnly);
  const [reason, setReason] = useState(person.restrictions.reason ?? '');
  const [errors, setErrors] = useState({});

  const denied = allKeys.filter((k) => !allowed.has(k));

  function setMany(keys, on) {
    setAllowed((prev) => {
      const next = new Set(prev);
      for (const key of keys) {
        if (on) next.add(key);
        else next.delete(key);
      }
      return next;
    });
  }

  async function handleSubmit() {
    if (!readOnly && denied.length === 0) {
      setErrors({ deniedPermissions: 'Untick at least one permission, or turn on read-only.' });
      return;
    }
    try {
      await onSubmit({ deniedPermissions: denied, readOnly, reason: reason.trim() || undefined });
    } catch (error) {
      setErrors(fieldErrorsFromApi(error));
    }
  }

  return (
    <Modal
      open
      size="lg"
      title={`Restrict ${person.name}`}
      description="Takes effect on their very next request, without signing them out. They are told why."
      onClose={onClose}
      onSubmit={handleSubmit}
      submitText="Save restrictions"
    >
      {errors._form ? (
        <div className="alert alert-danger" role="alert">
          {errors._form}
        </div>
      ) : null}
      <Form.Check
        type="switch"
        id="restrict-readonly"
        className="crm-mb-3"
        label="Read-only: they can look at everything they can already see, but change nothing"
        checked={readOnly}
        onChange={(e) => setReadOnly(e.target.checked)}
      />
      {errors.deniedPermissions ? (
        <div className="alert alert-warning" role="alert">
          {errors.deniedPermissions}
        </div>
      ) : null}
      <PermissionMatrix
        roleId={`restrict-${person.id}`}
        groups={groups}
        permissions={allowed}
        isAll={false}
        readOnly={readOnly}
        canSet={() => true}
        onSetMany={setMany}
        ariaLabel="Permissions this person may keep"
      />
      <div className="crm-small crm-muted crm-mt-2">
        {readOnly ? 'Read-only is on: every permission except viewing is removed.' : `${denied.length} permission${denied.length === 1 ? '' : 's'} will be denied.`}
      </div>
      <FormField label="Reason" optional help="Shown to them and kept in the audit trail." error={errors.reason} className="crm-mt-3">
        <Form.Control as="textarea" rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
      </FormField>
    </Modal>
  );
}
