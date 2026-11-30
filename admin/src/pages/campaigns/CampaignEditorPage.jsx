import { useState } from 'react';
import { allowNextNavigation, useUnsavedChanges } from '@/store/unsaved.store';
import Card from 'react-bootstrap/Card';
import Form from 'react-bootstrap/Form';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Button, FormField, LoadingSkeleton, PageHeader } from '@/components/ui';
import { ROUTES, campaignDetailPath } from '@/constants/routePaths';
import { CampaignLoadError } from '@/features/campaigns/components/CampaignLoadError';
import { AudienceStep } from '@/features/campaigns/components/AudienceStep';
import { MessageStep } from '@/features/campaigns/components/MessageStep';
import { ReviewStep } from '@/features/campaigns/components/ReviewStep';
import { EMPTY_AUDIENCE, audiencePayload, toDateInput } from '@/features/campaigns/campaignFormat';
import { useCampaign, useCreateCampaign, useScheduleCampaign, useStartCampaign, useUpdateCampaign } from '@/features/campaigns/hooks/useCampaigns';
import { useNotice } from '@/hooks/useNotice';
import { can } from '@/lib/permissions/can';
import { useAuthStore } from '@/store/auth.store';
import './CampaignsPage.css';

const STEPS = ['Basics', 'Audience', 'Message', 'Review and send'];
const EMPTY_FORM = { name: '', channel: 'email', audience: EMPTY_AUDIENCE, templateId: '', subject: '', bodyText: '', design: null };

const fromCampaign = (c) => ({
  name: c.name,
  channel: c.channel,
  audience: { ...EMPTY_AUDIENCE, ...c.audience, createdFrom: toDateInput(c.audience.createdFrom), createdTo: toDateInput(c.audience.createdTo) },
  templateId: c.templateId ?? '',
  subject: c.subject ?? '',
  bodyText: c.bodyText ?? '',
  design: c.bodyHtml ? { editor: c.editor === 'blocks' ? 'blocks' : 'html', blocks: c.blocks, html: c.bodyHtml } : null,
});

function toPayload(form) {
  const common = { name: form.name.trim(), channel: form.channel, audience: audiencePayload(form.audience) };
  if (form.channel === 'whatsapp') return { ...common, templateId: form.templateId || undefined };
  return {
    ...common,
    subject: form.subject,
    bodyText: form.bodyText,
    bodyHtml: form.design?.html ?? '',
    blocks: form.design?.editor === 'blocks' ? form.design.blocks : null,
    editor: form.design?.editor ?? 'text',
  };
}

/** Create or edit a draft campaign: basics, audience, message, then review and send. A draft is saved at each step. */
export function CampaignEditorPage() {
  const { campaignId } = useParams();
  const navigate = useNavigate();
  const permissions = useAuthStore((s) => s.permissions);
  const { show } = useNotice();
  const existing = useCampaign(campaignId);
  const create = useCreateCampaign();
  const update = useUpdateCampaign();
  const start = useStartCampaign();
  const schedule = useScheduleCampaign();
  const [form, setForm] = useState(EMPTY_FORM);
  const [loadedFrom, setLoadedFrom] = useState(null);
  const [draftId, setDraftId] = useState(campaignId ?? null);
  const [step, setStep] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(null);
  const [savedJson, setSavedJson] = useState(() => JSON.stringify(EMPTY_FORM)); // the form as last loaded or saved
  useUnsavedChanges(JSON.stringify(form) !== savedJson);

  // Fill the form once from the saved draft (setting state while rendering is allowed when it is guarded like this).
  if (campaignId && existing.data && loadedFrom !== campaignId) {
    setLoadedFrom(campaignId);
    setForm(fromCampaign(existing.data.data));
    setSavedJson(JSON.stringify(fromCampaign(existing.data.data)));
  }

  if (campaignId && existing.isLoading) return <LoadingSkeleton count={4} label="Loading campaign" />;
  if (campaignId && existing.isError) return <CampaignLoadError error={existing.error} onRetry={() => existing.refetch()} />;
  if (campaignId && existing.data && existing.data.data.status !== 'draft') {
    return (
      <Card body className="crm-stack">
        <h2 className="crm-card-title crm-flush">This campaign can no longer be edited</h2>
        <p className="crm-muted crm-flush">Only a draft can be changed. A running campaign can be paused or cancelled from its page.</p>
        <div>
          <Button as={Link} to={campaignDetailPath(campaignId)}>
            Open the campaign
          </Button>
        </div>
      </Card>
    );
  }

  const patch = (change) => setForm((f) => ({ ...f, ...change }));

  /** Writes the draft to the server (creating it the first time) and returns its id. */
  async function saveDraft() {
    if (!draftId) {
      const created = await create.mutateAsync(toPayload(form));
      setDraftId(created.data.id);
      setSavedJson(JSON.stringify(form));
      return created.data.id;
    }
    await update.mutateAsync({ id: draftId, body: toPayload(form) });
    setSavedJson(JSON.stringify(form));
    return draftId;
  }

  function problem() {
    if (step === 0 && form.name.trim().length < 2) return 'Give the campaign a name (at least 2 characters).';
    if (step === 2 && form.channel === 'whatsapp' && !form.templateId) return 'Choose an approved WhatsApp template.';
    if (step === 2 && form.channel === 'email' && !form.subject.trim()) return 'Add a subject for the email.';
    if (step === 2 && form.channel === 'email' && !form.bodyText.trim() && !form.design?.html?.trim()) return 'Write the email.';
    return '';
  }

  async function next() {
    const issue = problem();
    if (issue) return setError(issue);
    setError('');
    try {
      await saveDraft();
      setStep((s) => Math.min(s + 1, STEPS.length - 1));
    } catch (e) {
      setError(e.message);
    }
  }

  async function launch(kind, when) {
    setError('');
    setBusy(kind);
    try {
      const id = await saveDraft();
      if (kind === 'start') await start.mutateAsync(id);
      else await schedule.mutateAsync({ id, scheduledAt: new Date(when).toISOString() });
      show(kind === 'start' ? 'Campaign started. It is sent in small batches.' : 'Campaign scheduled.');
      allowNextNavigation();
      navigate(ROUTES.campaigns, { replace: true }); // Back never reopens the sent form
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  }

  async function saveDraftOnly() {
    try {
      await saveDraft();
      show('Draft saved.');
    } catch (e) {
      setError(e.message);
    }
  }

  function closeEditor() {
    navigate(ROUTES.campaigns);
  }

  return (
    <div className={`crm-stack crm-stack--lg crm-campaign-editor${step === 1 ? ' crm-campaign-editor--fit' : ''}`}>
      <PageHeader title={campaignId ? 'Edit campaign' : 'New campaign'} subtitle="Choose who gets what, check it, then send." />
      <ol className="crm-campaign-steps" aria-label="Steps">
        {STEPS.map((label, i) => (
          <li key={label} className={i === step ? 'is-active' : i < step ? 'is-done' : ''} aria-current={i === step ? 'step' : undefined}>
            {i < step ? (
              // A finished step is the way back to it.
              <button type="button" className="crm-campaign-steps__back" onClick={() => { setError(''); setStep(i); }}>
                {i + 1}. {label}
              </button>
            ) : (
              `${i + 1}. ${label}`
            )}
          </li>
        ))}
      </ol>

      <Card body className="crm-stack">
        {step === 0 ? (
          <div className="crm-grid crm-grid--lg">
            <div className="crm-col-lg-6">
              <FormField label="Campaign name" required help="For your team only. Customers never see it." className="crm-form-field--flush">
                <Form.Control value={form.name} maxLength={120} placeholder="e.g. Diwali offer" onChange={(e) => patch({ name: e.target.value })} />
              </FormField>
            </div>
            <div className="crm-col-lg-6">
              <FormField label="Channel" required help={draftId ? 'Changing the channel clears the message you wrote.' : undefined} className="crm-form-field--flush">
                <Form.Select value={form.channel} onChange={(e) => patch({ channel: e.target.value, templateId: '', subject: '', bodyText: '', design: null })}>
                  <option value="email">Email</option>
                  <option value="whatsapp">WhatsApp (approved template)</option>
                </Form.Select>
              </FormField>
            </div>
          </div>
        ) : null}
        {step === 1 ? <AudienceStep channel={form.channel} audience={form.audience} onChange={(audience) => patch({ audience })} /> : null}
        {step === 2 ? <MessageStep form={form} onChange={setForm} onNotice={show} /> : null}
        {step === 3 ? (
          <ReviewStep form={form} draftId={draftId} busy={busy} canSend={can(permissions, 'campaign:manage')} onStart={() => launch('start')} onSchedule={(when) => launch('schedule', when)} />
        ) : null}

        {error ? (
          <div className="alert alert-danger crm-alert-tight crm-flush" role="alert">
            {error}
          </div>
        ) : null}
        <div className="crm-actions-end crm-campaign-footer">
          <div className="crm-cluster">
            {step < STEPS.length - 1 ? (
              <Button variant="primary" onClick={next} loading={create.isPending || update.isPending}>
                Save and next
              </Button>
            ) : null}
            <Button onClick={saveDraftOnly} disabled={form.name.trim().length < 2}>
              Save draft
            </Button>
            <Button onClick={closeEditor}>Cancel</Button>
          </div>
        </div>
      </Card>
    </div>
  );
}
