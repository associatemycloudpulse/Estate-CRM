import { useState } from 'react';
import Card from 'react-bootstrap/Card';
import Form from 'react-bootstrap/Form';
import { ArrowDown, ArrowUp, ChevronDown, PlusLg } from 'react-bootstrap-icons';
import { Button, FormField, IconButton, Modal, StatusBadge } from '@/components/ui';
import { REQUIRED_FIELD_OPTIONS } from '@/features/leads/leadFormat';
import { fieldErrorsFromApi } from '@/lib/api/query';
import './SettingsEditors.css';

const CATEGORY_LABEL = { won: 'Won', lost: 'Lost', cancelled: 'Cancelled' };
const DEFAULT_STALLED_DAYS = 7;

const toggle = (list, value) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);

/** Rules for one stage: fields needed to enter it, stages a lead may move to next, and when a lead counts as stalled. */
function StageRules({ row, index, rows, canManage, error, onChange }) {
  const open = row.category === 'open';
  const targets = rows.filter((r) => r !== row && r.key && r.category !== 'won' && r.category !== 'cancelled');
  return (
    <div className="crm-edit-row__rules crm-stack crm-stack--sm" id={`stage-rules-${index}`}>
      <fieldset className="crm-stack crm-stack--sm">
        <legend className="crm-small crm-strong crm-flush">Required before a lead enters this stage</legend>
        <div className="crm-edit-row__checks">
          {REQUIRED_FIELD_OPTIONS.map(([path, label]) => (
            <Form.Check
              key={path}
              type="checkbox"
              id={`stage-${index}-req-${path}`}
              label={label}
              checked={(row.requiredFields ?? []).includes(path)}
              disabled={!canManage}
              onChange={() => onChange({ requiredFields: toggle(row.requiredFields ?? [], path) })}
            />
          ))}
        </div>
      </fieldset>
      {open ? (
        <>
          <fieldset className="crm-stack crm-stack--sm">
            <legend className="crm-small crm-strong crm-flush">A lead here may only move to</legend>
            <p className="crm-muted crm-small crm-flush">
              Tick none to allow any stage. Won and Cancelled are set by the booking, so they are not listed.
            </p>
            <div className="crm-edit-row__checks">
              {targets.length ? (
                targets.map((t) => (
                  <Form.Check
                    key={t.key}
                    type="checkbox"
                    id={`stage-${index}-next-${t.key}`}
                    label={t.name}
                    checked={(row.allowedNext ?? []).includes(t.key)}
                    disabled={!canManage}
                    onChange={() => onChange({ allowedNext: toggle(row.allowedNext ?? [], t.key) })}
                  />
                ))
              ) : (
                <span className="crm-muted crm-small">No other stage to choose from.</span>
              )}
            </div>
          </fieldset>
          <FormField
            label="Mark a lead as stalled after (days)"
            help="Leave empty to never flag leads in this stage."
            error={error}
            className="crm-form-field--flush crm-edit-row__days"
          >
            <Form.Control
              type="number"
              min={1}
              max={365}
              value={row.stalledAfterDays ?? ''}
              disabled={!canManage}
              onChange={(e) => onChange({ stalledAfterDays: e.target.value === '' ? null : Number(e.target.value) })}
            />
          </FormField>
        </>
      ) : null}
    </div>
  );
}

/** Asks where the leads of a stage should go before it is deleted. Their stage history keeps the move. */
function DeleteStageModal({ stage, stages, onClose, onConfirm }) {
  const options = stages.filter((s) => s.key !== stage.key && s.category === 'open' && s.active && !s.isNew);
  const [target, setTarget] = useState(options[0]?.key ?? '');
  const [error, setError] = useState('');

  async function handleSubmit() {
    if (!target) {
      setError('Choose a stage');
      return;
    }
    try {
      await onConfirm(target);
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <Modal
      open
      title={`Delete ${stage.name}?`}
      description="Any leads in this stage move to the stage you choose. Each move is kept in the lead's stage history."
      onClose={onClose}
      onSubmit={handleSubmit}
      submitText="Delete stage"
    >
      {error ? (
        <div className="alert alert-danger" role="alert">
          {error}
        </div>
      ) : null}
      <FormField label="Move its leads to" required>
        <Form.Select value={target} onChange={(e) => setTarget(e.target.value)}>
          {options.map((s) => (
            <option key={s.key} value={s.key}>
              {s.name}
            </option>
          ))}
        </Form.Select>
      </FormField>
    </Modal>
  );
}

/**
 * Reorder, rename, recolour and (for open stages) deactivate pipeline stages, or add a new open stage. Each stage also
 * has rules: required fields, allowed next stages and a stalled limit. Custom stages can be deleted (their leads move
 * to another stage first). Won / Lost / Cancelled are fixed outcomes and always stay active.
 */
export function PipelineStagesEditor({ stages, canManage, onSave, onDelete }) {
  const [rows, setRows] = useState(() => stages.map((s) => ({ ...s })));
  const [openRules, setOpenRules] = useState(() => new Set());
  const [deleting, setDeleting] = useState(null);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const dirty = JSON.stringify(rows) !== JSON.stringify(stages);

  function change(index, patch) {
    setSaved(false);
    setRows((prev) => prev.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  }

  function move(index, delta) {
    setSaved(false);
    setRows((prev) => {
      const next = [...prev];
      const target = index + delta;
      if (target < 0 || target >= next.length) return prev;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  function addStage() {
    setSaved(false);
    setRows((prev) => [
      ...prev,
      {
        name: '',
        color: '#64748b',
        category: 'open',
        active: true,
        isNew: true,
        requiredFields: [],
        allowedNext: [],
        stalledAfterDays: DEFAULT_STALLED_DAYS,
      },
    ]);
  }

  function removeNew(index) {
    setRows((prev) => prev.filter((_, i) => i !== index));
  }

  function toggleRules(id) {
    setOpenRules((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleSave() {
    const found = {};
    const seen = new Set();
    rows.forEach((r, i) => {
      const name = r.name.trim();
      if (name.length < 2) found[`stages.${i}.name`] = 'Enter at least 2 characters';
      else if (seen.has(name.toLowerCase())) found[`stages.${i}.name`] = 'Duplicate name';
      seen.add(name.toLowerCase());
      const days = r.stalledAfterDays;
      if (r.category === 'open' && days != null && (!Number.isInteger(days) || days < 1 || days > 365)) {
        found[`stages.${i}.stalledAfterDays`] = 'Enter 1 to 365 days';
      }
    });
    if (!rows.some((r) => r.category === 'open' && r.active)) found.stages = 'Keep at least one open stage active';
    setErrors(found);
    if (Object.keys(found).length) return;

    setSaving(true);
    try {
      await onSave(
        rows.map((r) => ({
          key: r.isNew ? undefined : r.key,
          name: r.name.trim(),
          color: r.color,
          active: r.active,
          requiredFields: r.requiredFields ?? [],
          allowedNext: r.allowedNext ?? [],
          ...(r.category === 'open' ? { stalledAfterDays: r.stalledAfterDays ?? null } : {}),
        })),
      );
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
        Stages run top to bottom. Won, Lost and Cancelled are fixed outcomes. A lead becomes Won only when its booking is
        confirmed, and Cancelled only when that booking is cancelled. Lost always asks for a reason.
      </p>
      {errors._form || errors.stages ? (
        <div className="alert alert-danger crm-flush" role="alert">
          {errors._form || errors.stages}
        </div>
      ) : null}

      <ol className="crm-list crm-stack crm-stack--sm">
        {rows.map((row, index) => {
          const fixed = row.category !== 'open';
          const nameError = errors[`stages.${index}.name`];
          const rulesId = row.key ?? `new-${index}`;
          const rulesOpen = openRules.has(rulesId);
          const ruleCount = (row.requiredFields?.length ?? 0) + (row.allowedNext?.length ?? 0);
          return (
            <li key={rulesId} className="crm-cluster crm-item">
              <span className="crm-muted crm-small crm-edit-row__index">
                {index + 1}
              </span>
              <Form.Control
                type="color"
                aria-label={`Colour for ${row.name || 'new stage'}`}
                value={row.color}
                onChange={(e) => change(index, { color: e.target.value })}
                disabled={!canManage}
                className="crm-edit-row__color"
              />
              <div className="crm-edit-row__main">
                <Form.Control
                  aria-label={`Name of stage ${index + 1}`}
                  value={row.name}
                  onChange={(e) => change(index, { name: e.target.value })}
                  disabled={!canManage}
                  isInvalid={Boolean(nameError)}
                  placeholder="Stage name"
                />
                {nameError ? <div className="invalid-feedback crm-form-field__error">{nameError}</div> : null}
              </div>
              {fixed ? (
                <StatusBadge tone={row.category === 'won' ? 'success' : row.category === 'lost' ? 'danger' : 'neutral'} size="sm">
                  {CATEGORY_LABEL[row.category]} outcome
                </StatusBadge>
              ) : (
                <Form.Check
                  type="switch"
                  id={`stage-active-${index}`}
                  label="Active"
                  checked={row.active}
                  onChange={(e) => change(index, { active: e.target.checked })}
                  disabled={!canManage}
                />
              )}
              <Button
                size="sm"
                icon={<ChevronDown className={`crm-edit-row__chevron${rulesOpen ? ' is-open' : ''}`} />}
                aria-expanded={rulesOpen}
                aria-controls={`stage-rules-${index}`}
                aria-label={`Rules for ${row.name || 'new stage'}`}
                onClick={() => toggleRules(rulesId)}
              >
                Rules{ruleCount ? ` (${ruleCount})` : ''}
              </Button>
              {canManage ? (
                <div className="crm-cluster crm-cluster--nowrap crm-cluster--tight">
                  <IconButton label="Move up" icon={<ArrowUp />} disabled={index === 0} onClick={() => move(index, -1)} />
                  <IconButton label="Move down" icon={<ArrowDown />} disabled={index === rows.length - 1} onClick={() => move(index, 1)} />
                  {row.isNew ? (
                    <Button size="sm" variant="danger-outline" onClick={() => removeNew(index)}>
                      Remove
                    </Button>
                  ) : row.baseline === false && !fixed && onDelete ? (
                    <Button size="sm" variant="danger-outline" aria-label={`Delete ${row.name}`} disabled={dirty} title={dirty ? 'Save or discard your changes first' : undefined} onClick={() => setDeleting(row)}>
                      Delete
                    </Button>
                  ) : null}
                </div>
              ) : null}
              {rulesOpen ? (
                <StageRules
                  row={row}
                  index={index}
                  rows={rows}
                  canManage={canManage}
                  error={errors[`stages.${index}.stalledAfterDays`]}
                  onChange={(patch) => change(index, patch)}
                />
              ) : null}
            </li>
          );
        })}
      </ol>

      {canManage ? (
        <div className="crm-form-actions">
          <Button className="me-auto" icon={<PlusLg />} onClick={addStage}>
            Add stage
          </Button>
          {saved && !dirty ? (
            <span className="crm-small crm-success" role="status">
              Saved
            </span>
          ) : null}
          <Button onClick={() => { setRows(stages.map((s) => ({ ...s }))); setErrors({}); }} disabled={saving || !dirty}>
            Cancel
          </Button>
          <Button variant="primary" onClick={handleSave} loading={saving} disabled={!dirty}>
            Save pipeline
          </Button>
        </div>
      ) : null}

      {deleting ? (
        <DeleteStageModal
          stage={deleting}
          stages={rows}
          onClose={() => setDeleting(null)}
          onConfirm={async (migrateToKey) => {
            await onDelete(deleting, migrateToKey);
            setDeleting(null);
          }}
        />
      ) : null}
    </Card>
  );
}
