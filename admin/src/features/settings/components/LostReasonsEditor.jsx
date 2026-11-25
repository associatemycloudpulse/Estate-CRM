import { useState } from 'react';
import Card from 'react-bootstrap/Card';
import Form from 'react-bootstrap/Form';
import { PlusLg } from 'react-bootstrap-icons';
import { Button } from '@/components/ui';
import './SettingsEditors.css';
import { fieldErrorsFromApi } from '@/lib/api/query';

/** Add, rename or deactivate the reasons offered when a lead is marked Lost. Reasons are never deleted. */
export function LostReasonsEditor({ reasons, canManage, onSave }) {
  const [rows, setRows] = useState(() => reasons.map((r) => ({ ...r })));
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const dirty = JSON.stringify(rows) !== JSON.stringify(reasons);

  const change = (index, patch) => {
    setSaved(false);
    setRows((prev) => prev.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  };

  async function handleSave() {
    const found = {};
    const seen = new Set();
    rows.forEach((r, i) => {
      const label = r.label.trim();
      if (label.length < 2) found[`reasons.${i}.label`] = 'Enter at least 2 characters';
      else if (seen.has(label.toLowerCase())) found[`reasons.${i}.label`] = 'Duplicate reason';
      seen.add(label.toLowerCase());
    });
    if (!rows.some((r) => r.active)) found.reasons = 'Keep at least one reason active';
    setErrors(found);
    if (Object.keys(found).length) return;

    setSaving(true);
    try {
      await onSave(rows.map((r) => ({ key: r.isNew ? undefined : r.key, label: r.label.trim(), active: r.active })));
      setSaved(true);
    } catch (error) {
      setErrors(fieldErrorsFromApi(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card body className="crm-stack">
      <p className="crm-muted crm-flush">
        Agents choose one of these when a prospect is marked Lost. Deactivate a reason to hide it without losing history.
      </p>
      {errors._form || errors.reasons ? (
        <div className="alert alert-danger crm-flush" role="alert">
          {errors._form || errors.reasons}
        </div>
      ) : null}
      <ul className="crm-list crm-stack crm-stack--sm">
        {rows.map((row, index) => (
          <li key={row.key ?? `new-${index}`} className="crm-cluster crm-item">
            <div className="crm-edit-row__main">
              <Form.Control
                aria-label={`Reason ${index + 1}`}
                value={row.label}
                onChange={(e) => change(index, { label: e.target.value })}
                disabled={!canManage}
                isInvalid={Boolean(errors[`reasons.${index}.label`])}
              />
              {errors[`reasons.${index}.label`] ? (
                <div className="invalid-feedback crm-form-field__error">{errors[`reasons.${index}.label`]}</div>
              ) : null}
            </div>
            <Form.Check
              type="switch"
              id={`reason-active-${index}`}
              label="Active"
              checked={row.active}
              onChange={(e) => change(index, { active: e.target.checked })}
              disabled={!canManage}
            />
            {canManage && row.isNew ? (
              <Button size="sm" variant="danger-outline" onClick={() => setRows((prev) => prev.filter((_, i) => i !== index))}>
                Remove
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
      {canManage ? (
        <div className="crm-form-actions">
          <Button className="me-auto" icon={<PlusLg />} onClick={() => setRows((prev) => [...prev, { label: '', active: true, isNew: true }])}>
            Add reason
          </Button>
          {saved && !dirty ? (
            <span className="crm-small crm-success" role="status">
              Saved
            </span>
          ) : null}
          <Button onClick={() => { setRows(reasons.map((r) => ({ ...r }))); setErrors({}); }} disabled={saving || !dirty}>
            Cancel
          </Button>
          <Button variant="primary" onClick={handleSave} loading={saving} disabled={!dirty}>
            Save reasons
          </Button>
        </div>
      ) : null}
    </Card>
  );
}
