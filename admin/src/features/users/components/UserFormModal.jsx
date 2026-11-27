import { useState } from 'react';
import Form from 'react-bootstrap/Form';
import { MultiSelect } from '@/components/forms/MultiSelect';
import { PasswordInput } from '@/components/forms/PasswordInput';
import { FormField, Modal } from '@/components/ui';
import { listFrom } from '@/features/agents/agentFormat';
import { fieldErrorsFromApi } from '@/lib/api/query';
import { useAuthStore } from '@/store/auth.store';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateUserForm(values, mode) {
  const errors = {};
  if (values.name.trim().length < 2) errors.name = 'Enter at least 2 characters';
  if (mode === 'create') {
    if (!EMAIL_RE.test(values.email.trim())) errors.email = 'Enter a valid email address';
    if (values.password.length < 8 || !/[A-Za-z]/.test(values.password) || !/\d/.test(values.password)) {
      errors.password = 'At least 8 characters with a letter and a number';
    }
  }
  if (values.phone && !/^[+\d][\d\s()-]{6,19}$/.test(values.phone.trim())) {
    errors.phone = 'Enter a valid phone number';
  }
  if (!values.roleId) errors.roleId = 'Choose a role';
  if (mode === 'edit' && values.maxOpenLeads !== '') {
    const n = Number(values.maxOpenLeads);
    if (!Number.isInteger(n) || n < 0 || n > 10000) errors.maxOpenLeads = 'Whole number from 0 to 10000';
  }
  return errors;
}

/** Converts form values to the API payload for create / update. */
export function toUserPayload(values, mode) {
  const base = {
    name: values.name.trim(),
    phone: values.phone.trim() || (mode === 'edit' ? null : undefined),
    roleId: values.roleId,
    teamId: values.teamId || (mode === 'edit' ? null : undefined),
    branch: values.branch.trim() || (mode === 'edit' ? null : undefined),
    territories: listFrom(values.territories),
    projectIds: values.projectIds,
    skills: listFrom(values.skills),
    languages: listFrom(values.languages),
  };
  if (mode === 'create') {
    return { ...base, email: values.email.trim(), password: values.password, status: 'active' };
  }
  return {
    ...base,
    available: values.available,
    maxOpenLeads: values.maxOpenLeads === '' ? null : Number(values.maxOpenLeads),
  };
}

/**
 * Create or edit a user. Mount it only while open so the form resets each time.
 * `onSubmit(values)` must return a promise; a thrown ApiError is shown beside the fields.
 */
export function UserFormModal({ mode = 'create', user, roles = [], teams = [], projects = [], title, onClose, onSubmit }) {
  const actorIsSuper = useAuthStore((s) => s.user?.roleKey) === 'super_admin';
  const [values, setValues] = useState({
    name: user?.name ?? '',
    email: user?.email ?? '',
    phone: user?.phone ?? '',
    password: '',
    roleId: user?.roleId ?? '',
    teamId: user?.teamId ?? '',
    available: user?.available ?? true,
    maxOpenLeads: user?.maxOpenLeads != null ? String(user.maxOpenLeads) : '',
    branch: user?.branch ?? '',
    territories: (user?.territories ?? []).join(', '),
    projectIds: user?.projectIds ?? [],
    skills: (user?.skills ?? []).join(', '),
    languages: (user?.languages ?? []).join(', '),
  });
  const [errors, setErrors] = useState({});

  const set = (key) => (event) => setValues((v) => ({ ...v, [key]: event.target.value }));

  async function handleSubmit() {
    const found = validateUserForm(values, mode);
    setErrors(found);
    if (Object.keys(found).length) return;
    try {
      await onSubmit(values);
    } catch (error) {
      setErrors(fieldErrorsFromApi(error));
    }
  }

  return (
    <Modal
      open
      size="lg"
      title={title ?? (mode === 'create' ? 'Add user' : 'Edit user')}
      onClose={onClose}
      onSubmit={handleSubmit}
      submitText={mode === 'create' ? 'Create user' : 'Save changes'}
    >
      {errors._form ? (
        <div className="alert alert-danger" role="alert">
          {errors._form}
        </div>
      ) : null}
      <div className="crm-grid">
        <div className={mode === 'create' ? 'crm-col-sm-6' : 'crm-col-12'}>
          <FormField label="Full name" required error={errors.name}>
            <Form.Control value={values.name} onChange={set('name')} autoComplete="off" />
          </FormField>
        </div>
        {mode === 'create' ? (
          <>
            <div className="crm-col-sm-6">
              <FormField label="Email" required error={errors.email}>
                <Form.Control type="email" value={values.email} onChange={set('email')} autoComplete="off" />
              </FormField>
            </div>
            <div className="crm-col-sm-6">
              <FormField label="Temporary password" required error={errors.password} help="Share it securely; an admin can reset it later.">
                <PasswordInput value={values.password} onChange={set('password')} autoComplete="new-password" />
              </FormField>
            </div>
          </>
        ) : null}
        <div className="crm-col-sm-6">
          <FormField label="Phone" optional error={errors.phone}>
            <Form.Control value={values.phone} onChange={set('phone')} inputMode="tel" />
          </FormField>
        </div>
        <div className="crm-col-sm-6">
          <FormField label="Role" required error={errors.roleId}>
            <Form.Select value={values.roleId} onChange={set('roleId')}>
              <option value="">Select a role…</option>
              {roles.filter((r) => r.key !== 'super_admin' || actorIsSuper || r.id === values.roleId).map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </Form.Select>
          </FormField>
        </div>
        <div className="crm-col-sm-6">
          <FormField label="Team" optional error={errors.teamId}>
            <Form.Select value={values.teamId} onChange={set('teamId')}>
              <option value="">No team</option>
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </Form.Select>
          </FormField>
        </div>
        <div className="crm-col-sm-6">
          <FormField label="Branch" optional error={errors.branch}>
            <Form.Control value={values.branch} onChange={set('branch')} />
          </FormField>
        </div>
        {projects.length ? (
          <div className="crm-col-sm-6">
            <FormField label="Assigned projects" optional group help="Leads interested in a project go to its specialists when that rule is on.">
              {(aria) => (
                <MultiSelect {...aria} label="Assigned projects" idPrefix="agent-project" emptyText="All projects" options={projects} value={values.projectIds} onChange={(projectIds) => setValues((v) => ({ ...v, projectIds }))} />
              )}
            </FormField>
          </div>
        ) : null}
      </div>
      <FormField label="Territory" optional error={errors.territories} help="Cities or localities this person covers, separated by commas. Empty means everywhere.">
        <Form.Control value={values.territories} onChange={set('territories')} placeholder="Baner, Aundh, Wakad" />
      </FormField>
      <div className="crm-grid">
        <div className="crm-col-sm-6">
          <FormField label="Skills" optional error={errors.skills} help="Separate with commas.">
            <Form.Control value={values.skills} onChange={set('skills')} />
          </FormField>
        </div>
        <div className="crm-col-sm-6">
          <FormField label="Languages" optional error={errors.languages} help="Separate with commas.">
            <Form.Control value={values.languages} onChange={set('languages')} />
          </FormField>
        </div>
      </div>
      {mode === 'edit' ? (
        <>
          <Form.Check
            type="checkbox"
            id="user-available"
            className="crm-mb-3"
            label="Available for new leads (automatic assignment)"
            checked={values.available}
            onChange={(e) => setValues((v) => ({ ...v, available: e.target.checked }))}
          />
          <FormField label="Max open leads" optional error={errors.maxOpenLeads} help="Leave empty for no limit.">
            <Form.Control value={values.maxOpenLeads} onChange={set('maxOpenLeads')} inputMode="numeric" />
          </FormField>
        </>
      ) : null}
    </Modal>
  );
}
