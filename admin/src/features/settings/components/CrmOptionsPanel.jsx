import { useState } from 'react';
import Card from 'react-bootstrap/Card';
import Form from 'react-bootstrap/Form';
import { Button, ErrorState, LoadingSkeleton } from '@/components/ui';
import { useCrmOptions, useSaveCrmOptions } from '@/features/settings/hooks/useSettings';
import { useNotice } from '@/hooks/useNotice';
import { fieldErrorsFromApi } from '@/lib/api/query';
import './SettingsEditors.css';

const KINDS = [
  { kind: 'priorities', field: 'priorities', title: 'Lead priorities', help: 'The names shown for Hot, Warm and Cold. Priorities are set by people and stay separate from the pipeline stage and the lead score.', canSwitchOff: false },
  { kind: 'property-types', field: 'propertyTypes', title: 'Property types', help: 'A type that is switched off is not offered for new properties or requirements. Existing records keep their type.', canSwitchOff: true },
  { kind: 'follow-up-types', field: 'followUpTypes', title: 'Follow-up task types', help: 'A type that is switched off is not offered for new follow-ups. Existing tasks keep theirs.', canSwitchOff: true },
];

/** One list of fixed keys whose label (and on/off, where allowed) the company can change. Keys cannot be added or removed. */
function OptionList({ spec, items, canManage }) {
  const save = useSaveCrmOptions();
  const { show } = useNotice();
  const [rows, setRows] = useState(() => items.map((i) => ({ ...i })));
  const [error, setError] = useState('');
  const dirty = JSON.stringify(rows) !== JSON.stringify(items);
  const change = (index, patch) => setRows((r) => r.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  const saveLabel = `Save ${spec.title.toLowerCase()}`;

  function cancel() {
    setError('');
    setRows(items.map((i) => ({ ...i })));
  }

  async function submit() {
    setError('');
    if (rows.some((r) => r.label.trim().length < 1)) return setError('Every option needs a name.');
    if (spec.canSwitchOff && !rows.some((r) => r.active)) return setError('Keep at least one option switched on.');
    try {
      await save.mutateAsync({ kind: spec.kind, items: rows.map((r) => ({ key: r.key, label: r.label.trim(), ...(spec.field === 'priorities' ? { color: r.color } : { active: r.active }) })) });
      show(`${spec.title} saved.`);
    } catch (err) {
      setError(fieldErrorsFromApi(err)._form ?? err.details?.[0]?.message ?? err.message);
    }
  }

  return (
    <Card body className="crm-stack crm-options-card">
      <h2 className="crm-card-title crm-flush">{spec.title}</h2>
      <p className="crm-muted crm-flush">{spec.help}</p>
      {error ? <div className="alert alert-danger crm-alert-tight crm-flush" role="alert">{error}</div> : null}
      <ul className="crm-list crm-stack crm-stack--sm">
        {rows.map((row, index) => (
          <li key={row.key} className="crm-cluster crm-item crm-options-row">
            <span className="crm-options-row__key">{row.key.replace(/_/g, ' ')}</span>
            <div className="crm-edit-row__main">
              <Form.Control
                aria-label={`${spec.title}: name for ${row.key.replace(/_/g, ' ')}`}
                value={row.label}
                maxLength={40}
                disabled={!canManage}
                onChange={(e) => change(index, { label: e.target.value })}
              />
            </div>
            {spec.canSwitchOff ? (
              <Form.Check
                type="switch"
                id={`${spec.kind}-${row.key}`}
                label="Offered"
                checked={row.active}
                disabled={!canManage}
                onChange={(e) => change(index, { active: e.target.checked })}
              />
            ) : null}
          </li>
        ))}
      </ul>
      {canManage ? (
        <div className="crm-options-card__footer">
          <Button variant="default" size="lg" onClick={cancel} disabled={!dirty || save.isPending}>
            Cancel
          </Button>
          <Button
            variant="primary"
            size="lg"
            className="crm-options-card__save"
            aria-label={saveLabel}
            onClick={submit}
            loading={save.isPending}
            disabled={!dirty}
          >
            Save
          </Button>
        </div>
      ) : null}
    </Card>
  );
}

export function CrmOptionsPanel({ canManage }) {
  const options = useCrmOptions();
  if (options.isLoading) return <LoadingSkeleton label="Loading options" />;
  if (options.isError) return <ErrorState onRetry={() => options.refetch()} />;
  // Remount after a save so each list shows what the server kept.
  const stamp = JSON.stringify(options.data.data);
  return (
    <div className="crm-stack crm-stack--lg">
      {KINDS.map((spec) => (
        <OptionList key={`${spec.kind}-${stamp.length}-${stamp.slice(0, 40)}`} spec={spec} items={options.data.data[spec.field]} canManage={canManage} />
      ))}
    </div>
  );
}
