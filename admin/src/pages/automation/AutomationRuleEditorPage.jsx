import { useState } from 'react';
import { allowNextNavigation, useUnsavedChanges } from '@/store/unsaved.store';
import Card from 'react-bootstrap/Card';
import { PlusLg, Trash } from 'react-bootstrap-icons';
import { useNavigate, useParams } from 'react-router-dom';
import { LeadPicker } from '@/components/forms/LeadPicker';
import { Button, ErrorState, FormField, Input, LoadingSkeleton, PageHeader, Select, StatusBadge } from '@/components/ui';
import { ROUTES } from '@/constants/routePaths';
import { EMPTY_RULE,FIELD_LABELS, FOLLOW_UP_TYPES, OPERATORS, formToPayload, isEventField, ruleToForm } from '@/features/automation/automationFormat';
import { AutomationNav } from '@/features/automation/components/AutomationNav';
import { useAutomationCatalog, useAutomationRule, useCreateRule, usePreviewRule, useSetRuleEnabled, useTestRule, useUpdateRule } from '@/features/automation/hooks/useAutomation';
import { useTemplates } from '@/features/communications/hooks/useCommunications';
import { useNotice } from '@/hooks/useNotice';
import { can } from '@/lib/permissions/can';
import { useAuthStore } from '@/store/auth.store';
import './AutomationPages.css';

const options = (list) => list.map((value) => ({ value, label: value.replace(/_/g, ' ') }));

function ActionParams({ action, onChange, templates }) {
  const set = (key) => (e) => onChange({ ...action.params, [key]: e.target.value });
  switch (action.type) {
    case 'create_follow_up':
      return (
        <div className="crm-grid">
          <div className="crm-col-sm-6"><Select label="Type" options={options(FOLLOW_UP_TYPES)} value={action.params.type ?? 'call'} onChange={set('type')} /></div>
          <div className="crm-col-sm-6"><Input label="Due in (minutes)" type="number" min={5} value={action.params.dueInMinutes ?? 60} onChange={set('dueInMinutes')} /></div>
          <div className="crm-col-12"><Input label="Title" optional maxLength={120} value={action.params.title ?? ''} onChange={set('title')} /></div>
        </div>
      );
    case 'create_escalation_task':
      return (
        <div className="crm-grid">
          <div className="crm-col-sm-6"><Input label="Due in (minutes)" type="number" min={5} value={action.params.dueInMinutes ?? 60} onChange={set('dueInMinutes')} /></div>
          <div className="crm-col-sm-6"><Input label="Title" optional maxLength={120} value={action.params.title ?? ''} onChange={set('title')} /></div>
        </div>
      );
    case 'notify_agent':
    case 'notify_manager':
      return (
        <div className="crm-grid">
          <div className="crm-col-sm-6"><Input label="Notification title" optional maxLength={160} value={action.params.title ?? ''} onChange={set('title')} /></div>
          <div className="crm-col-sm-6"><Input label="Message" optional maxLength={400} value={action.params.message ?? ''} onChange={set('message')} /></div>
        </div>
      );
    case 'send_whatsapp_template':
    case 'send_email_template': {
      const channel = action.type === 'send_whatsapp_template' ? 'whatsapp' : 'email';
      const usable = templates.filter((t) => t.channel === channel && t.active && (channel === 'email' || t.whatsappTemplateName));
      return (
        <Select
          label={channel === 'whatsapp' ? 'Approved WhatsApp template' : 'Email template'}
          placeholder="Choose a template"
          options={usable.map((t) => ({ value: t.id, label: t.name }))}
          value={action.params.templateId ?? ''}
          onChange={set('templateId')}
          help={channel === 'whatsapp' ? 'Only templates linked to a WhatsApp-approved template are listed. Consent is checked again when the rule runs.' : 'Consent is checked again when the rule runs.'}
        />
      );
    }
    case 'update_workflow_fields':
      return (
        <div className="crm-grid">
          <div className="crm-col-sm-6"><Select label="Set priority" placeholder="Leave unchanged" options={['hot', 'warm', 'cold', 'not_assessed']} value={action.params.priority ?? ''} onChange={set('priority')} /></div>
          <div className="crm-col-sm-6"><Input label="Add tags" optional help="Comma separated" value={action.params.addTags ?? ''} onChange={set('addTags')} /></div>
        </div>
      );
    default:
      return <p className="crm-small crm-muted crm-flush">The next eligible agent is chosen with the company's assignment rules. A lead that already has an owner is never reassigned.</p>;
  }
}

/** Loads the rule (when editing) and only then shows the editor, so the form starts from the saved values. */
export function AutomationRuleEditorPage() {
  const { ruleId } = useParams();
  const rule = useAutomationRule(ruleId);
  const permissions = useAuthStore((s) => s.permissions);
  if (!can(permissions, 'automation:manage')) return <ErrorState error={{ message: 'You need permission to manage automation.' }} />;
  if (ruleId && rule.isError) return <ErrorState error={rule.error} onRetry={() => rule.refetch()} />;
  if (ruleId && !rule.data) return <LoadingSkeleton label="Loading rule" />;
  return <RuleEditor key={ruleId ?? 'new'} ruleId={ruleId} initial={ruleId ? ruleToForm(rule.data.data) : EMPTY_RULE} />;
}

/** Create or edit a rule, preview it, test it on a real lead, and switch it on once that test has passed. */
function RuleEditor({ ruleId, initial }) {
  const editing = Boolean(ruleId);
  const navigate = useNavigate();
  const { show } = useNotice();
  const rule = useAutomationRule(ruleId);
  const catalog = useAutomationCatalog();
  const templates = useTemplates({ active: true }).data?.data ?? [];
  const create = useCreateRule();
  const update = useUpdateRule();
  const preview = usePreviewRule();
  const test = useTestRule();
  const setEnabled = useSetRuleEnabled();
  const [form, setForm] = useState(initial);
  const [savedJson] = useState(() => JSON.stringify(initial)); // the rule as loaded
  useUnsavedChanges(JSON.stringify(form) !== savedJson);
  const [error, setError] = useState('');
  const [testLead, setTestLead] = useState(null);
  const [testResult, setTestResult] = useState(null);

  if (catalog.isLoading) return <LoadingSkeleton label="Loading rule" />;

  const saved = rule.data?.data;
  const patch = (changes) => setForm((f) => ({ ...f, ...changes }));
  const setAt = (key, i, value) => patch({ [key]: form[key].map((item, n) => (n === i ? value : item)) });
  const triggers = (catalog.data?.data.triggers ?? []).map((t) => ({ value: t.value, label: t.label }));
  const actionTypes = (catalog.data?.data.actions ?? []).map((a) => ({ value: a.value, label: a.label }));
  const fields = (catalog.data?.data.conditionFields ?? []).filter((f) => !isEventField(f) || form.trigger.event === 'lead.stage_changed');

  /** A finished save returns to the rules list; nothing is left unsaved, so the "unsaved changes" warning is skipped. */
  function backToList() {
    allowNextNavigation();
    navigate(ROUTES.automation, { replace: true });
  }

  async function save() {
    setError('');
    try {
      if (editing) {
        await update.mutateAsync({ id: ruleId, body: formToPayload(form) });
        show('Rule saved as a new version. It is switched off until you test it and switch it on again.');
      } else {
        await create.mutateAsync(formToPayload(form));
        show('Rule created. Open it to test it, then switch it on.');
      }
      backToList();
    } catch (err) {
      setError(err.details?.map((d) => `${d.path}: ${d.message}`).join('. ') || err.message);
    }
  }

  async function runTest() {
    setError('');
    try {
      const res = await test.mutateAsync({ id: ruleId, body: { leadId: testLead.id } });
      setTestResult(res.data);
    } catch (err) {
      setError(err.message);
    }
  }

  async function toggle() {
    try {
      await setEnabled.mutateAsync({ id: ruleId, enabled: !saved.enabled });
      show(saved.enabled ? 'Rule switched off.' : 'Rule switched on.');
      // Switching on is the last step. With edits still unsaved, the usual warning asks before leaving.
      if (!saved.enabled) navigate(ROUTES.automation, { replace: true });
    } catch (err) {
      show(err.message, 'danger');
    }
  }

  const showPreview = async () => {
    setError('');
    try {
      await preview.mutateAsync(formToPayload(form));
    } catch (err) {
      setError(err.details?.map((d) => `${d.path}: ${d.message}`).join('. ') || err.message);
    }
  };
  const previewData = preview.data?.data;

  return (
    <div className="crm-stack crm-stack--lg">
      <PageHeader
        title={editing ? 'Edit rule' : 'New rule'}
        titleExtra={saved ? <StatusBadge tone={saved.enabled ? 'success' : 'neutral'}>{saved.enabled ? 'On' : 'Off'}</StatusBadge> : null}
      />
      <AutomationNav />
      {error ? <div className="alert alert-danger crm-flush" role="alert">{error}</div> : null}

      <Card body className="crm-stack crm-stack--lg">
        <h2 className="crm-card-title crm-flush">Rule</h2>
        <div className="crm-grid crm-grid--lg">
          <div className="crm-col-sm-6"><Input label="Name" required maxLength={120} value={form.name} onChange={(e) => patch({ name: e.target.value })} /></div>
          <div className="crm-col-sm-6"><Input label="Description" optional maxLength={500} value={form.description} onChange={(e) => patch({ description: e.target.value })} /></div>
        </div>

        <h3 className="crm-card-title crm-flush">When</h3>
        <div className="crm-grid crm-grid--lg">
          <div className="crm-col-sm-6">
            <Select label="Trigger" options={triggers} value={form.trigger.event} onChange={(e) => patch({ trigger: { event: e.target.value, params: { minutes: form.trigger.params.minutes } }, conditions: form.conditions.filter((c) => !isEventField(c.field) || e.target.value === 'lead.stage_changed') })} />
          </div>
          {form.trigger.event === 'lead.not_contacted' ? (
            <div className="crm-col-sm-6">
              <Input label="Minutes without contact" type="number" min={5} required value={form.trigger.params.minutes} onChange={(e) => patch({ trigger: { ...form.trigger, params: { minutes: e.target.value } } })} />
            </div>
          ) : null}
        </div>

        <h3 className="crm-card-title crm-flush">Only if</h3>
        {form.conditions.map((c, i) => (
          <div key={i} className="crm-rule-row">
            <div className="crm-grid">
              <div className="crm-col-sm-5"><Select label="Field" options={fields.map((f) => ({ value: f, label: FIELD_LABELS[f] ?? f }))} value={c.field} onChange={(e) => setAt('conditions', i, { ...c, field: e.target.value })} /></div>
              <div className="crm-col-sm-3"><Select label="Operator" options={OPERATORS} value={c.operator} onChange={(e) => setAt('conditions', i, { ...c, operator: e.target.value })} /></div>
              <div className="crm-col-sm-4">
                <Input label="Value" help={['in', 'nin'].includes(c.operator) ? 'Comma separated' : c.field === 'hasOwner' || c.operator === 'exists' ? 'true or false' : undefined} value={String(c.value ?? '')} onChange={(e) => setAt('conditions', i, { ...c, value: e.target.value })} />
              </div>
            </div>
            <div><Button size="sm" icon={<Trash aria-hidden />} onClick={() => patch({ conditions: form.conditions.filter((_, n) => n !== i) })}>Remove condition</Button></div>
          </div>
        ))}
        <div><Button size="sm" icon={<PlusLg aria-hidden />} onClick={() => patch({ conditions: [...form.conditions, { field: 'priority', operator: 'eq', value: '' }] })}>Add condition</Button></div>

        <h3 className="crm-card-title crm-flush">Then</h3>
        {form.actions.map((a, i) => (
          <div key={i} className="crm-rule-row">
            <Select label={`Action ${i + 1}`} options={actionTypes} value={a.type} onChange={(e) => setAt('actions', i, { type: e.target.value, params: {} })} />
            <ActionParams action={a} templates={templates} onChange={(params) => setAt('actions', i, { ...a, params })} />
            {form.actions.length > 1 ? <div><Button size="sm" icon={<Trash aria-hidden />} onClick={() => patch({ actions: form.actions.filter((_, n) => n !== i) })}>Remove action</Button></div> : null}
          </div>
        ))}
        {form.actions.length < 6 ? <div><Button size="sm" icon={<PlusLg aria-hidden />} onClick={() => patch({ actions: [...form.actions, { type: 'notify_agent', params: {} }] })}>Add action</Button></div> : null}

        <h3 className="crm-card-title crm-flush">Safety limits</h3>
        <div className="crm-grid crm-grid--lg">
          <div className="crm-col-sm-6"><Input label="Most runs per lead per day" type="number" min={1} max={20} value={form.limits.maxRunsPerLeadPerDay} onChange={(e) => patch({ limits: { ...form.limits, maxRunsPerLeadPerDay: e.target.value } })} /></div>
          <div className="crm-col-sm-6"><Input label="Cooldown after a run (minutes)" type="number" min={0} value={form.limits.cooldownMinutes} onChange={(e) => patch({ limits: { ...form.limits, cooldownMinutes: e.target.value } })} /></div>
        </div>
        <div className="crm-cluster">
          <Button variant="primary" loading={create.isPending || update.isPending} onClick={save}>{editing ? 'Save new version' : 'Create rule'}</Button>
          <Button loading={preview.isPending} onClick={showPreview}>Preview</Button>
        </div>
      </Card>

      {previewData ? (
        <Card body className="crm-stack crm-stack--sm">
          <h2 className="crm-card-title crm-flush">Preview (nothing was run or saved)</h2>
          <ul className="crm-rule-preview">
            <li><strong>When:</strong> {previewData.summary.when}</li>
            <li><strong>Only if:</strong> {previewData.summary.conditions.length ? previewData.summary.conditions.join('; ') : 'always'}</li>
            <li><strong>Then:</strong> {previewData.summary.actions.join(', ')}</li>
            <li><strong>Limits:</strong> {previewData.summary.limits}</li>
          </ul>
          <p className="crm-flush">
            {previewData.sample.conditionsNeedEvent
              ? 'Stage conditions depend on the move itself, so they are checked when you test on a lead.'
              : `${previewData.sample.matching} of the latest ${previewData.sample.checked} open leads match the conditions right now.`}
          </p>
          {previewData.actionPreview ? (
            <>
              <strong>For {previewData.actionPreview.leadName}, the actions would:</strong>
              <ul className="crm-rule-preview">
                {previewData.actionPreview.actions.map((a) => (
                  <li key={a.index}><StatusBadge domain="automation" value={a.status} /> {a.message}</li>
                ))}
              </ul>
            </>
          ) : null}
        </Card>
      ) : null}

      {editing ? (
        <Card body className="crm-stack crm-stack--sm">
          <h2 className="crm-card-title crm-flush">Test mode</h2>
          <p className="crm-muted crm-flush">Pick a lead. The rule is checked as if the trigger had just happened, and every action says what it would do. Nothing is sent, assigned or changed.</p>
          <FormField label="Lead to test on"><LeadPicker value={testLead} onChange={setTestLead} /></FormField>
          <div className="crm-cluster">
            <Button variant="primary" disabled={!testLead} loading={test.isPending} onClick={runTest}>Run test</Button>
            {saved ? (
              <Button onClick={toggle} loading={setEnabled.isPending} disabled={!saved.enabled && !saved.testedCurrentVersion}>
                {saved.enabled ? 'Switch rule off' : 'Switch rule on'}
              </Button>
            ) : null}
          </div>
          {saved && !saved.enabled && !saved.testedCurrentVersion ? <span className="crm-small crm-muted">Run a test on the current version to unlock switching on.</span> : null}
          {testResult ? (
            <div className="crm-stack crm-stack--sm">
              <div className="crm-cluster crm-cluster--inline">
                <StatusBadge domain="automation" value={testResult.status} />
                <span>{testResult.skipReasonText ?? 'The conditions matched.'}</span>
              </div>
              <ul className="crm-rule-preview">
                {testResult.actionResults.map((r) => (
                  <li key={r.index}><StatusBadge domain="automation" value={r.status} /> <strong>{r.label}:</strong> {r.message}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </Card>
      ) : null}
    </div>
  );
}
