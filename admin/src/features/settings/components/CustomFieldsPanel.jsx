import { useState } from 'react';
import Card from 'react-bootstrap/Card';
import Form from 'react-bootstrap/Form';
import { PlusLg } from 'react-bootstrap-icons';
import { Button, EmptyState, ErrorState, LoadingSkeleton, StatusBadge } from '@/components/ui';
import { useCustomFields, useSaveCustomFields } from '@/features/settings/hooks/useSettings';
import { useNotice } from '@/hooks/useNotice';
import './CustomFieldsPanel.css';

const TYPES = [
  ['text', 'Text'],
  ['number', 'Number'],
  ['date', 'Date'],
  ['select', 'Choose one'],
  ['multiselect', 'Choose several'],
  ['boolean', 'Yes / no'],
];
const MAX_FIELDS = 30;
const hasChoices = (type) => type === 'select' || type === 'multiselect';
const choicesOf = (text) => text.split(',').map((o) => o.trim()).filter(Boolean);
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
        rows.map((r) => ({ key: r.key, label: r.label.trim(), type: r.type, options: hasChoices(r.type) ? choicesOf(r.optionsText) : undefined, required: r.required, active: r.active })),
      );
      show('Custom fields saved.');
    } catch (err) {
      setError(err.details?.map((d) => d.message).join('. ') || err.message);
    }
  }

  return (
    <Card body className="crm-stack">
      <div className="crm-cf__header">
        <div className="crm-cf__intro">
          <h2 className="crm-card-title crm-card-title--spaced">Custom fields</h2>
          <p className="crm-muted crm-small crm-flush">
            Extra questions on every lead. A field can be switched off but never removed, so values already saved on leads are never lost. The type of a field cannot change once leads hold a value for it.
          </p>
        </div>
        <StatusBadge tone="neutral" size="sm" dot={false}>
          {rows.length} of {MAX_FIELDS} fields
        </StatusBadge>
      </div>
      {error ? <div className="alert alert-danger crm-alert-tight crm-flush" role="alert">{error}</div> : null}
      {rows.length ? (
        <ul className="crm-list crm-stack crm-stack--sm">
          {rows.map((row, index) => (
            <li key={row.key ?? `new-${index}`} className={`crm-cf__field${row.active ? '' : ' is-off'}`}>
              <div className="crm-cf__row">
                <span className="crm-cf__number" aria-hidden="true">{index + 1}</span>
                <div>
                  <span className="crm-cf__label" aria-hidden="true">Field name</span>
                  <Form.Control aria-label={`Field ${index + 1} name`} placeholder="e.g. Preferred floor" value={row.label} maxLength={60} disabled={!canManage} onChange={(e) => change(index, { label: e.target.value })} />
                </div>
                <div>
                  <span className="crm-cf__label" aria-hidden="true">Answer type</span>
                  <Form.Select aria-label={`Field ${index + 1} type`} value={row.type} disabled={!canManage || !row.isNew} onChange={(e) => change(index, { type: e.target.value })}>
                    {TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </Form.Select>
                </div>
                <div className="crm-cf__toggles">
                  <Form.Check type="switch" id={`cf-required-${index}`} label="Required" checked={row.required} disabled={!canManage} onChange={(e) => change(index, { required: e.target.checked })} />
                  <Form.Check type="switch" id={`cf-active-${index}`} label="Active" checked={row.active} disabled={!canManage} onChange={(e) => change(index, { active: e.target.checked })} />
                  {canManage && row.isNew ? <Button size="sm" variant="danger-outline" onClick={() => setRows((r) => r.filter((_, i) => i !== index))}>Remove</Button> : null}
                </div>
              </div>
              {hasChoices(row.type) ? (
                <div className="crm-cf__choices">
                  <span className="crm-cf__label" aria-hidden="true">Choices (separate with commas)</span>
                  <Form.Control aria-label={`Field ${index + 1} choices`} placeholder="e.g. Ground, Middle, Top" value={row.optionsText} disabled={!canManage} onChange={(e) => change(index, { optionsText: e.target.value })} />
                  {choicesOf(row.optionsText).length ? (
                    <div className="crm-cf__chips" aria-hidden="true">
                      {[...new Set(choicesOf(row.optionsText))].map((o) => <span key={o} className="crm-cf__chip">{o}</span>)}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState compact title="No custom fields yet" description="Add a field to ask something extra on every lead." />
      )}
      {canManage ? (
        <>
          <Button className="crm-cf__add" icon={<PlusLg aria-hidden />} onClick={() => setRows((r) => [...r, { label: '', type: 'text', required: false, active: true, optionsText: '', isNew: true }])} disabled={rows.length >= MAX_FIELDS}>Add field</Button>
          <div className="crm-cf__footer">
            {dirty ? <span className="crm-muted crm-small me-auto" role="status">You have unsaved changes.</span> : null}
            <Button variant="primary" onClick={submit} loading={save.isPending} disabled={!dirty}>Save fields</Button>
            <Button onClick={() => { setRows(toRows(fields)); setError(''); }} disabled={save.isPending || !dirty}>Cancel</Button>
          </div>
        </>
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
