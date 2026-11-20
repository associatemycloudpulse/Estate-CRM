import { useMemo, useState } from 'react';
import Form from 'react-bootstrap/Form';
import { ShieldCheck } from 'react-bootstrap-icons';
import { Button, FormField, Modal } from '@/components/ui';
import { PermissionMatrix } from '@/features/roles/components/PermissionMatrix';
import { SCOPES } from '@/features/roles/components/RoleEditor';
import { fieldErrorsFromApi } from '@/lib/api/query';
import './EditRoleModal.css';

/**
 * Reference-style “Edit role” dialog: name / data access, Grant all · Clear all, then the permission matrix.
 */
export function EditRoleModal({ role, groups, grantable, onClose, onSave, onDelete }) {
  const allKeys = useMemo(() => groups.flatMap((g) => g.keys), [groups]);
  const startPermissions = useMemo(
    () => (role.permissions.includes('*') ? allKeys : role.permissions),
    [role.permissions, allKeys],
  );
  const [name, setName] = useState(role.name);
  const [dataScope, setDataScope] = useState(role.dataScope);
  const [permissions, setPermissions] = useState(new Set(startPermissions));
  const [errors, setErrors] = useState({});

  const canSet = (key) => grantable.has('*') || grantable.has(key);
  const grantableKeys = allKeys.filter((key) => grantable.has('*') || grantable.has(key));

  const dirty =
    name !== role.name ||
    dataScope !== role.dataScope ||
    [...permissions].sort().join() !== [...startPermissions].sort().join();

  function setMany(keys, on) {
    setPermissions((prev) => {
      const next = new Set(prev);
      for (const key of keys) {
        if (on) next.add(key);
        else next.delete(key);
      }
      return next;
    });
  }

  async function handleSubmit() {
    if (name.trim().length < 2) {
      setErrors({ name: 'Enter at least 2 characters' });
      return;
    }
    setErrors({});
    try {
      const body = { dataScope, permissions: allKeys.filter((k) => permissions.has(k)) };
      if (!role.isSystem) body.name = name.trim();
      await onSave(role.id, body);
    } catch (error) {
      setErrors(fieldErrorsFromApi(error));
      throw error;
    }
  }

  return (
    <Modal
      open
      size="xl"
      dialogClassName="crm-edit-role-modal"
      title={`Edit role — ${role.name}`}
      onClose={onClose}
      onSubmit={handleSubmit}
      submitText="Save role"
      submitDisabled={!dirty}
    >
      <div className="crm-edit-role-modal__body">
        <div className="crm-edit-role-modal__intro">
          <span className="crm-edit-role-modal__icon" aria-hidden="true">
            <ShieldCheck />
          </span>
          <p className="crm-muted crm-small crm-flush">Tick what this role may do. You can only grant permissions you hold.</p>
        </div>

        {errors._form ? (
          <div className="alert alert-danger crm-flush" role="alert">
            {errors._form}
          </div>
        ) : null}
        {errors.permissions ? (
          <div className="alert alert-danger crm-flush" role="alert">
            {errors.permissions}
          </div>
        ) : null}

        <div className="crm-grid">
          <div className="crm-col-md-6">
            <FormField label="Name" error={errors.name} className="crm-form-field--flush">
              <Form.Control value={name} onChange={(e) => setName(e.target.value)} disabled={role.isSystem} />
            </FormField>
          </div>
          <div className="crm-col-md-6">
            <FormField label="Data access" help="Which records people in this role can see." className="crm-form-field--flush">
              <Form.Select value={dataScope} onChange={(e) => setDataScope(e.target.value)} aria-label="Data access">
                {SCOPES.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </Form.Select>
            </FormField>
          </div>
        </div>

        <div className="crm-edit-role-modal__bulk">
          <Button size="sm" onClick={() => setMany(grantableKeys, true)} disabled={!grantableKeys.length}>
            Grant all
          </Button>
          <Button size="sm" onClick={() => setMany(grantableKeys, false)} disabled={!grantableKeys.length}>
            Clear all
          </Button>
          {!role.isSystem ? (
            <Button size="sm" variant="danger-outline" className="ms-auto" onClick={() => onDelete(role)}>
              Delete role
            </Button>
          ) : null}
        </div>

        <PermissionMatrix
          roleId={`edit-${role.id}`}
          groups={groups}
          permissions={permissions}
          isAll={false}
          readOnly={false}
          canSet={canSet}
          onSetMany={setMany}
          ariaLabel="Edit permission matrix"
        />
      </div>
    </Modal>
  );
}
