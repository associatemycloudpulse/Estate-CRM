import { useState } from 'react';
import Card from 'react-bootstrap/Card';
import Form from 'react-bootstrap/Form';
import { Button, ErrorState, FormField, LoadingSkeleton } from '@/components/ui';
import { useSuperCompany, useSuperModules, useUpdateCompanyControls } from '@/features/super-admin/hooks/useSuperAdmin';
import { useNotice } from '@/hooks/useNotice';
import { fieldErrorsFromApi } from '@/lib/api/query';

function Controls({ company, modules }) {
  const update = useUpdateCompanyControls();
  const { show } = useNotice();
  const [values, setValues] = useState({
    name: company.name,
    legalName: company.legalName ?? '',
    email: company.contact.email ?? '',
    phone: company.contact.phone ?? '',
    website: company.contact.website ?? '',
    maxUsers: company.controls.maxUsers != null ? String(company.controls.maxUsers) : '',
    auditRetentionDays: company.controls.auditRetentionDays != null ? String(company.controls.auditRetentionDays) : '',
    maxFileMb: company.controls.maxFileMb != null ? String(company.controls.maxFileMb) : '',
    storageQuotaMb: company.controls.storageQuotaMb != null ? String(company.controls.storageQuotaMb) : '',
    deletedFileRetentionDays: company.controls.deletedFileRetentionDays != null ? String(company.controls.deletedFileRetentionDays) : '',
    disabled: new Set(company.controls.disabledModules),
    leadEntry: company.controls.superAdminLeadEntry === true,
  });
  const [errors, setErrors] = useState({});
  const set = (key) => (event) => setValues((v) => ({ ...v, [key]: event.target.value }));
  const toggle = (id) =>
    setValues((v) => {
      const next = new Set(v.disabled);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return { ...v, disabled: next };
    });

  async function handleSubmit(event) {
    event.preventDefault();
    const found = {};
    if (values.name.trim().length < 2) found.name = 'Enter at least 2 characters';
    const max = values.maxUsers.trim() === '' ? null : Number(values.maxUsers);
    if (max !== null && (!Number.isInteger(max) || max < 1 || max > 100000)) found['controls.maxUsers'] = 'A whole number of at least 1, or leave empty for no limit';
    // Platform controls: empty means "no limit / built-in default"; a number must be inside the range the server accepts.
    const limit = (key, min, max, label) => {
      if (values[key].trim() === '') return null;
      const n = Number(values[key]);
      if (!Number.isInteger(n) || n < min || n > max) found[`controls.${key}`] = `${label}: a whole number from ${min} to ${max}, or leave empty`;
      return n;
    };
    const auditRetentionDays = limit('auditRetentionDays', 90, 3650, 'Audit retention');
    const maxFileMb = limit('maxFileMb', 1, 25, 'Largest upload');
    const storageQuotaMb = limit('storageQuotaMb', 10, 10_000_000, 'Storage quota');
    const deletedFileRetentionDays = limit('deletedFileRetentionDays', 1, 365, 'Deleted file retention');
    setErrors(found);
    if (Object.keys(found).length) return;
    try {
      await update.mutateAsync({
        name: values.name.trim(),
        legalName: values.legalName.trim() || null,
        contact: { email: values.email.trim() || null, phone: values.phone.trim() || null, website: values.website.trim() || null },
        controls: { disabledModules: modules.map((m) => m.id).filter((id) => values.disabled.has(id)), maxUsers: max, auditRetentionDays, maxFileMb, storageQuotaMb, deletedFileRetentionDays, superAdminLeadEntry: values.leadEntry },
      });
      show('Company controls saved.');
    } catch (error) {
      setErrors(fieldErrorsFromApi(error));
    }
  }

  return (
    <Form onSubmit={handleSubmit} noValidate className="crm-stack crm-stack--lg">
      {errors._form ? (
        <div className="alert alert-danger" role="alert">
          {errors._form}
        </div>
      ) : null}
      <Card body className="crm-no-hover">
        <fieldset className="crm-form-grid" disabled={update.isPending}>
          <legend className="crm-legend">Company profile</legend>
          <div className="crm-span-6">
            <FormField label="Company name" required error={errors.name} className="crm-form-field--flush">
              <Form.Control value={values.name} onChange={set('name')} />
            </FormField>
          </div>
          <div className="crm-span-6">
            <FormField label="Legal name" optional className="crm-form-field--flush">
              <Form.Control value={values.legalName} onChange={set('legalName')} />
            </FormField>
          </div>
          <div className="crm-span-4">
            <FormField label="Contact email" optional error={errors['contact.email']} className="crm-form-field--flush">
              <Form.Control type="email" value={values.email} onChange={set('email')} />
            </FormField>
          </div>
          <div className="crm-span-4">
            <FormField label="Contact phone" optional error={errors['contact.phone']} className="crm-form-field--flush">
              <Form.Control value={values.phone} onChange={set('phone')} inputMode="tel" />
            </FormField>
          </div>
          <div className="crm-span-4">
            <FormField label="Website" optional className="crm-form-field--flush">
              <Form.Control value={values.website} onChange={set('website')} />
            </FormField>
          </div>
        </fieldset>
      </Card>

      <Card body className="crm-no-hover">
        <fieldset disabled={update.isPending}>
          <legend className="crm-legend">Module access</legend>
          <p className="crm-muted">
            Switch a module off to remove it for every Admin and every other role. You always keep access. People see only what is on.
          </p>
          <div className="crm-grid" role="group" aria-label="Modules">
            {modules.map((m) => (
              <div key={m.id} className="crm-col-sm-6 crm-col-lg-4">
                <Form.Check
                  type="switch"
                  id={`module-${m.id}`}
                  label={m.label}
                  checked={!values.disabled.has(m.id)}
                  onChange={() => toggle(m.id)}
                />
              </div>
            ))}
          </div>
        </fieldset>
      </Card>

      <Card body className="crm-no-hover">
        <fieldset disabled={update.isPending}>
          <legend className="crm-legend">Lead entry</legend>
          <p className="crm-muted">
            As Super Admin you manage people, assignment policies, ownership, duplicates, audit logs and reports. Sales Managers and agents enter leads.
            Turn this on only for an emergency, to let your own account add or import leads by hand.
          </p>
          <Form.Check
            type="switch"
            id="super-admin-lead-entry"
            label="Allow manual lead entry for the Super Admin (emergency)"
            checked={values.leadEntry}
            onChange={(event) => setValues((v) => ({ ...v, leadEntry: event.target.checked }))}
          />
        </fieldset>
      </Card>

      <Card body className="crm-no-hover">
        <fieldset disabled={update.isPending}>
          <legend className="crm-legend">Staff accounts</legend>
          <FormField
            label="Maximum staff accounts"
            optional
            error={errors['controls.maxUsers']}
            help="Counts active and invited accounts. New and re-activated accounts are refused at the limit. Leave empty for no limit."
            className="crm-form-field--flush"
          >
            <Form.Control value={values.maxUsers} onChange={set('maxUsers')} inputMode="numeric" style={{ maxWidth: '12rem' }} />
          </FormField>
        </fieldset>
      </Card>

      <Card body className="crm-no-hover">
        <fieldset className="crm-form-grid" disabled={update.isPending}>
          <legend className="crm-legend">Files and audit trail</legend>
          <p className="crm-muted crm-span-12">
            These limits belong to you alone. The company's Admin can read them but not change them. Leave a box empty for no limit (or the built-in default).
          </p>
          <div className="crm-span-6">
            <FormField label="Keep the audit trail for (days)" optional error={errors['controls.auditRetentionDays']} help="Entries older than this are erased. Empty keeps them forever. At least 90 days." className="crm-form-field--flush">
              <Form.Control value={values.auditRetentionDays} onChange={set('auditRetentionDays')} inputMode="numeric" />
            </FormField>
          </div>
          <div className="crm-span-6">
            <FormField label="Largest single upload (MB)" optional error={errors['controls.maxFileMb']} help="Lowers the limit of every file type. 1 to 25 MB." className="crm-form-field--flush">
              <Form.Control value={values.maxFileMb} onChange={set('maxFileMb')} inputMode="numeric" />
            </FormField>
          </div>
          <div className="crm-span-6">
            <FormField label="Total file storage (MB)" optional error={errors['controls.storageQuotaMb']} help="New uploads are refused once the company reaches this." className="crm-form-field--flush">
              <Form.Control value={values.storageQuotaMb} onChange={set('storageQuotaMb')} inputMode="numeric" />
            </FormField>
          </div>
          <div className="crm-span-6">
            <FormField label="Erase removed files after (days)" optional error={errors['controls.deletedFileRetentionDays']} help="A removed file can be recovered until then. Empty means 30 days." className="crm-form-field--flush">
              <Form.Control value={values.deletedFileRetentionDays} onChange={set('deletedFileRetentionDays')} inputMode="numeric" />
            </FormField>
          </div>
        </fieldset>
      </Card>

      <div className="crm-form-actions">
        <Button type="submit" variant="primary" loading={update.isPending}>
          Save controls
        </Button>
      </div>
    </Form>
  );
}

export function CompanyControls() {
  const company = useSuperCompany();
  const modules = useSuperModules();
  if (company.isLoading || modules.isLoading) return <LoadingSkeleton count={4} label="Loading company controls" />;
  if (company.isError || modules.isError) return <ErrorState onRetry={() => { company.refetch(); modules.refetch(); }} />;
  // Remount when the saved company changes so the form shows what was stored.
  return <Controls key={company.data.data.updatedAt} company={company.data.data} modules={modules.data.data} />;
}
