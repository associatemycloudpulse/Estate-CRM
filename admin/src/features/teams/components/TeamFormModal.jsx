import { useState } from 'react';
import Form from 'react-bootstrap/Form';
import { MultiSelect } from '@/components/forms/MultiSelect';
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
      size="lg"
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
      <div className="crm-grid">
        <div className="crm-col-sm-8">
          <FormField label="Team name" required error={errors.name}>
            <Form.Control value={values.name} onChange={set('name')} autoComplete="off" placeholder="e.g. North Sales" />
          </FormField>
        </div>
        <div className="crm-col-sm-4">
          <FormField label="Status" error={errors.status}>
            <Form.Select value={values.status} onChange={set('status')}>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </Form.Select>
          </FormField>
        </div>
        <div className={branches.length ? 'crm-col-sm-6' : 'crm-col-12'}>
          <FormField label="Manager" optional error={errors.managerId}>
            <Form.Select value={values.managerId} onChange={set('managerId')}>
              <option value="">No manager</option>
              {/* The Super Admin is not offered, unless already this team's manager. */}
              {managers.filter((m) => m.roleKey !== 'super_admin' || m.id === team?.managerId).map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </Form.Select>
          </FormField>
        </div>
        {branches.length ? (
          <div className="crm-col-sm-6">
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
          </div>
        ) : null}
      </div>
      <FormField label="Description" optional error={errors.description}>
        <Form.Control as="textarea" rows={2} value={values.description} onChange={set('description')} placeholder="What this team looks after" />
      </FormField>
      <FormField label="Territory" optional error={errors.territories} help="Cities or localities the team covers, separated by commas. Agents without a territory of their own work inside this.">
        <Form.Control value={values.territories} onChange={set('territories')} placeholder="Baner, Aundh, Wakad" />
      </FormField>
      {projects.length ? (
        <FormField label="Projects" optional group error={errors.projectIds} help="The projects the team sells. Agents without projects of their own work inside these.">
          {(aria) => (
            <MultiSelect {...aria} label="Projects" idPrefix="team-project" emptyText="All projects" options={projects} value={values.projectIds} onChange={(projectIds) => setValues((v) => ({ ...v, projectIds }))} />
          )}
        </FormField>
      ) : null}
    </Modal>
  );
}
