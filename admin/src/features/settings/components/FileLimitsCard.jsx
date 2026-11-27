import { useState } from 'react';
import Card from 'react-bootstrap/Card';
import Form from 'react-bootstrap/Form';
import { FormField } from '@/components/forms/FormField';
import { Button, ConfirmDialog, NoticeBanner } from '@/components/ui';
import { useSaveLimits } from '@/features/settings/hooks/useSettings';
import { useNotice } from '@/hooks/useNotice';
import { fieldErrorsFromApi } from '@/lib/api/query';

const FIELDS = [
  { key: 'auditRetentionDays', label: 'Keep the audit trail for (days)', min: 90, max: 3650, placeholder: 'Forever', help: 'Entries older than this are erased. Empty keeps them forever. At least 90 days.' },
  { key: 'maxFileMb', label: 'Largest single upload (MB)', min: 1, max: 25, placeholder: 'Default', help: 'Lowers the limit of every file type. 1 to 25 MB.' },
  { key: 'storageQuotaMb', label: 'Total file storage (MB)', min: 10, max: 10_000_000, placeholder: 'No limit', help: 'New uploads are refused once the company reaches this.' },
  { key: 'deletedFileRetentionDays', label: 'Erase removed files after (days)', min: 1, max: 365, placeholder: '30', help: 'A removed file can be recovered until then. Empty means 30 days.' },
];
const toText = (limits) => Object.fromEntries(FIELDS.map((f) => [f.key, limits[f.key] != null ? String(limits[f.key]) : '']));

function LimitsForm({ limits, onSaved }) {
  const save = useSaveLimits();
  const [saved] = useState(() => toText(limits));
  const [values, setValues] = useState(saved);
  const [errors, setErrors] = useState({});
  const [confirm, setConfirm] = useState(null); // the changes waiting for a yes, when old audit entries would be erased
  const dirty = FIELDS.some((f) => values[f.key].trim() !== saved[f.key]);

  async function send(changes) {
    try {
      await save.mutateAsync(changes);
      onSaved();
    } catch (error) {
      setErrors(fieldErrorsFromApi(error));
    }
  }

  function handleSubmit(event) {
    event.preventDefault();
    const found = {};
    const changes = {};
    for (const f of FIELDS) {
      const text = values[f.key].trim();
      if (text === saved[f.key]) continue;
      const number = text === '' ? null : Number(text);
      if (number !== null && (!Number.isInteger(number) || number < f.min || number > f.max)) {
        found[f.key] = `Enter a whole number from ${f.min} to ${f.max}, or leave it empty.`;
      } else changes[f.key] = number;
    }
    setErrors(found);
    if (Object.keys(found).length || !Object.keys(changes).length) return;
    const days = changes.auditRetentionDays;
    if (days && (limits.auditRetentionDays == null || days < limits.auditRetentionDays)) setConfirm(changes);
    else send(changes);
  }

  return (
    <Form onSubmit={handleSubmit} noValidate className="crm-stack">
      {errors._form ? (
        <div className="alert alert-danger crm-flush" role="alert">
          {errors._form}
        </div>
      ) : null}
      <fieldset disabled={save.isPending}>
        <legend className="visually-hidden">Files and audit trail limits</legend>
        <div className="crm-form-grid">
          {FIELDS.map((f) => (
            <div key={f.key} className="crm-span-6">
              <FormField label={f.label} optional error={errors[f.key]} help={f.help} className="crm-form-field--flush">
                <Form.Control value={values[f.key]} onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))} inputMode="numeric" placeholder={f.placeholder} />
              </FormField>
            </div>
          ))}
        </div>
      </fieldset>
      <div className="d-flex justify-content-end">
        <Button type="submit" variant="primary" loading={save.isPending} disabled={!dirty}>
          Save limits
        </Button>
      </div>
      {confirm ? (
        <ConfirmDialog
          title="Erase older audit entries?"
          description={`Audit entries older than ${confirm.auditRetentionDays} days will be erased permanently. This cannot be undone.`}
          confirmText="Save limits"
          onConfirm={() => send(confirm)}
          onClose={() => setConfirm(null)}
        />
      ) : null}
    </Form>
  );
}

/** Files and audit trail limits, for the Super Admin and the Admin. */
export function FileLimitsCard({ limits }) {
  const { notice, show, clear } = useNotice();
  return (
    <Card body className="crm-stack">
      <h2 className="h6 crm-strong crm-flush">Files and audit trail</h2>
      <NoticeBanner notice={notice} onClose={clear} />
      <LimitsForm key={JSON.stringify(limits)} limits={limits} onSaved={() => show('Limits saved.')} />
    </Card>
  );
}
