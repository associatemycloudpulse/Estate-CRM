import { useState } from 'react';
import Form from 'react-bootstrap/Form';
import { FormField, Modal } from '@/components/ui';
import { useProjectOptions } from '@/features/projects/hooks/useProjects';
import { useBranches } from '@/features/settings/hooks/useSettings';
import { fieldErrorsFromApi } from '@/lib/api/query';

/** Create or edit a team. `managers` is a list of `{ id, name }`. Mount only while open. */
export function TeamFormModal({ mode = 'create', team, managers = [], onClose, onSubmit }) {
  const [values, setValues] = useState({
    name: team?.name ?? '',
    description: team?.description ?? '',
    managerId: team?.managerId ?? '',
    status: team?.status ?? 'active',
    branchId: team?.branchId ?? '',
    territories: (team?.territories ?? []).join(', '),
    projectIds: team?.projectIds ?? [],
  });
  // Branches and projects are offered only to people who may read them; the team can still be saved without.
  const branches = useBranches({ retry: false }).data?.data?.filter((b) => b.status === 'active' || b.id === team?.branchId) ?? [];
  const projects = useProjectOptions().data?.data ?? [];
  const [errors, setErrors] = useState({});
  const set = (key) => (event) => setValues((v) => ({ ...v, [key]: event.target.value }));

  async function handleSubmit() {
    if (values.name.trim().length < 2) {
      setErrors({ name: 'Enter at least 2 characters' });
      return;
    }
    setErrors({});
    const coverage = { territories: values.territories.split(',').map((t) => t.trim()).filter(Boolean), projectIds: values.projectIds };
    const base = { name: values.name.trim(), status: values.status, ...coverage };
    const payload =
      mode === 'edit'
        ? { ...base, description: values.description.trim() || null, managerId: values.managerId || null, branchId: values.branchId || null }
        : { ...base, description: values.description.trim() || undefined, managerId: values.managerId || undefined, branchId: values.branchId || undefined };
    try {
      await onSubmit(payload);
    } catch (error) {
      setErrors(fieldErrorsFromApi(error));
    }
  }

  return (
    <Modal
      open
      title={mode === 'create' ? 'Add team' : 'Edit team'}
      onClose={onClose}
      onSubmit={handleSubmit}
      submitText={mode === 'create' ? 'Create team' : 'Save changes'}
    >
      {errors._form ? (
        <div className="alert alert-danger" role="alert">
          {errors._form}
        </div>
      ) : null}
      <FormField label="Team name" required error={errors.name}>
        <Form.Control value={values.name} onChange={set('name')} autoComplete="off" />
      </FormField>
      <FormField label="Description" optional error={errors.description}>
        <Form.Control as="textarea" rows={2} value={values.description} onChange={set('description')} />
      </FormField>
      <FormField label="Manager" optional error={errors.managerId}>
        <Form.Select value={values.managerId} onChange={set('managerId')}>
          <option value="">No manager</option>
          {managers.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </Form.Select>
      </FormField>
      {branches.length ? (
        <FormField label="Branch" optional error={errors.branchId}>
          <Form.Select value={values.branchId} onChange={set('branchId')}>
            <option value="">No branch</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Form.Select>
        </FormField>
      ) : null}
      <FormField label="Territory" optional error={errors.territories} help="Cities or localities the team covers, separated by commas. Agents without a territory of their own work inside this.">
        <Form.Control value={values.territories} onChange={set('territories')} placeholder="Baner, Aundh, Wakad" />
      </FormField>
      {projects.length ? (
        <FormField label="Projects" optional error={errors.projectIds} group help="The projects the team sells. Agents without projects of their own work inside these.">
          <div className="crm-stack crm-stack--sm" role="group" aria-label="Projects">
            {projects.map((p) => (
              <Form.Check
                key={p.id}
                type="checkbox"
                id={`team-project-${p.id}`}
                label={p.name}
                checked={values.projectIds.includes(p.id)}
                onChange={(e) => setValues((v) => ({ ...v, projectIds: e.target.checked ? [...v.projectIds, p.id] : v.projectIds.filter((id) => id !== p.id) }))}
              />
            ))}
          </div>
        </FormField>
      ) : null}
      <FormField label="Status" error={errors.status}>
        <Form.Select value={values.status} onChange={set('status')}>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
        </Form.Select>
      </FormField>
    </Modal>
  );
}
