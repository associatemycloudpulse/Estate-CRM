import { useState } from 'react';
import Card from 'react-bootstrap/Card';
import Form from 'react-bootstrap/Form';
import { PlusLg } from 'react-bootstrap-icons';
import { Button, ErrorState, LoadingSkeleton } from '@/components/ui';
import { useCustomFields, useSaveCustomFields } from '@/features/settings/hooks/useSettings';
import { useNotice } from '@/hooks/useNotice';
import './SettingsEditors.css';

const TYPES = [
  ['text', 'Text'],
  ['number', 'Number'],
  ['date', 'Date'],
  ['select', 'Choose one'],
  ['multiselect', 'Choose several'],
  ['boolean', 'Yes / no'],
];
const hasChoices = (type) => type === 'select' || type === 'multiselect';
const toRows = (fields) => fields.map((f) => ({ ...f, optionsText: (f.options ?? []).join(', ') }));

function Editor({ fields, canManage }) {
  const save = useSaveCustomFields();
  const { show } = useNotice();
  const [rows, setRows] = useState(() => toRows(fields));
  const [error, setError] = useState('');
  const dirty = JSON.stringify(rows.map(({ optionsText, ...r }) => ({ ...r, options: undefined, optionsText }))) !== JSON.stringify(toRows(fields).map(({ optionsText, ...r }) => ({ ...r, options: undefined, optionsText })));
  const change = (index, patch) => setRows((r) => r.map((row, i) => (i === index ? { ...row, ...patch } : row)));

  async function submit() {
    setError('');
    try {
      await save.mutateAsync(
        rows.map((r) => ({ key: r.key, label: r.label.trim(), type: r.type, options: hasChoices(r.type) ? r.optionsText.split(',').map((o) => o.trim()).filter(Boolean) : undefined, required: r.required, active: r.active })),
      );
      show('Custom fields saved.');
    } catch (err) {
      setError(err.details?.map((d) => d.message).join('. ') || err.message);
    }
  }

  return (
    <Card body className="crm-stack">
      <p className="crm-muted crm-flush">
        Extra questions on every lead. A field can be switched off but never removed, so values already saved on leads are never lost. The type of a field cannot change once leads hold a value for it.
      </p>
      {error ? <div className="alert alert-danger crm-alert-tight crm-flush" role="alert">{error}</div> : null}
      <ul className="crm-list crm-stack crm-stack--sm">
        {rows.map((row, index) => (
          <li key={row.key ?? `new-${index}`} className="crm-item crm-stack crm-stack--sm">
            <div className="crm-cluster">
              <div className="crm-edit-row__main">
                <Form.Control aria-label={`Field ${index + 1} name`} placeholder="Field name" value={row.label} maxLength={60} disabled={!canManage} onChange={(e) => change(index, { label: e.target.value })} />
              </div>
              <Form.Select aria-label={`Field ${index + 1} type`} className="crm-fit" value={row.type} disabled={!canManage || !row.isNew} onChange={(e) => change(index, { type: e.target.value })}>
                {TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </Form.Select>
              <Form.Check type="switch" id={`cf-required-${index}`} label="Required" checked={row.required} disabled={!canManage} onChange={(e) => change(index, { required: e.target.checked })} />
              <Form.Check type="switch" id={`cf-active-${index}`} label="Active" checked={row.active} disabled={!canManage} onChange={(e) => change(index, { active: e.target.checked })} />
              {canManage && row.isNew ? <Button size="sm" variant="danger-outline" onClick={() => setRows((r) => r.filter((_, i) => i !== index))}>Remove</Button> : null}
            </div>
            {hasChoices(row.type) ? (
              <Form.Control aria-label={`Field ${index + 1} choices`} placeholder="Choices, separated by commas" value={row.optionsText} disabled={!canManage} onChange={(e) => change(index, { optionsText: e.target.value })} />
            ) : null}
          </li>
        ))}
        {!rows.length ? <li className="crm-muted">No custom fields yet.</li> : null}
      </ul>
      {canManage ? (
        <div className="crm-form-actions">
          <Button className="me-auto" icon={<PlusLg aria-hidden />} onClick={() => setRows((r) => [...r, { label: '', type: 'text', required: false, active: true, optionsText: '', isNew: true }])} disabled={rows.length >= 30}>Add field</Button>
          <Button variant="primary" onClick={submit} loading={save.isPending} disabled={!dirty}>Save fields</Button>
          <Button onClick={() => { setRows(toRows(fields)); setError(''); }} disabled={save.isPending || !dirty}>Cancel</Button>
        </div>
      ) : null}
    </Card>
  );
}

export function CustomFieldsPanel({ canManage }) {
  const fields = useCustomFields();
  if (fields.isLoading) return <LoadingSkeleton label="Loading custom fields" />;
  if (fields.isError) return <ErrorState onRetry={() => fields.refetch()} />;
  return <Editor key={JSON.stringify(fields.data.data)} fields={fields.data.data} canManage={canManage} />;
}
