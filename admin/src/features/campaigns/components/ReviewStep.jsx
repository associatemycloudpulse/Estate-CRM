import { useState } from 'react';
import Form from 'react-bootstrap/Form';
import { Button, FormField } from '@/components/ui';
import { DateTimePicker } from '@/components/forms/DateTimePicker';
import { CHANNEL_LABELS, audiencePayload, formatMinutes, sendEstimate } from '@/features/campaigns/campaignFormat';
import { useAudienceCount, useChannelCapacity, useTestSend } from '@/features/campaigns/hooks/useCampaigns';
import { EmailPreview } from '@/features/communications/email-editor/EmailPreview';
import { fillSample } from '@/features/communications/placeholders';
import { useTemplates } from '@/features/communications/hooks/useCommunications';

/** Last look: what goes to whom, a test copy to yourself, and when. */
export function ReviewStep({ form, draftId, onStart, onSchedule, busy, canSend }) {
  const isEmail = form.channel === 'email';
  const count = useAudienceCount(form.channel, audiencePayload(form.audience));
  const templates = useTemplates({ channel: 'whatsapp' }, { enabled: !isEmail });
  const template = templates.data?.data.find((t) => t.id === form.templateId);
  const capacity = useChannelCapacity(form.channel);
  const test = useTestSend();
  const [to, setTo] = useState('');
  const [when, setWhen] = useState('');
  const [testResult, setTestResult] = useState(null);

  const eligible = count.data?.data.eligible ?? 0;
  const cap = capacity.data?.data;
  const estimate = cap?.ratePerMinute ? sendEstimate({ eligible, ratePerMinute: cap.ratePerMinute, remainingToday: cap.remainingToday, dailyLimit: cap.dailyLimit }) : null;
  // A live email campaign from a domain Resend has not verified would only be refused by Resend; the server blocks it too.
  const domainBlocked = Boolean(cap?.domain?.checked && cap.domain.status !== 'verified');
  const html = form.design?.html ?? `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.6;padding:24px;white-space:pre-wrap">${form.bodyText.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c])}</div>`;

  async function sendTest() {
    setTestResult(null);
    try {
      const res = await test.mutateAsync({ id: draftId, to });
      setTestResult({ ok: res.data.sent, text: res.data.message });
    } catch (error) {
      setTestResult({ ok: false, text: error.message });
    }
  }

  return (
    <div className="crm-grid crm-grid--lg">
      <div className="crm-col-lg-7 crm-stack">
        <h3 className="crm-inbox__subhead">Preview</h3>
        {isEmail ? (
          <EmailPreview html={html} subject={form.subject} footer />
        ) : (
          <div className="crm-bubble crm-bubble--out crm-prewrap">{template ? fillSample(template.body) : 'Choose a template in the previous step.'}</div>
        )}
        <span className="crm-small crm-muted">Example values are shown. Each lead gets their own name and details.</span>
      </div>

      <div className="crm-col-lg-5 crm-stack">
        <dl className="crm-inbox__facts">
          <div className="crm-inbox__fact">
            <dt>Campaign</dt>
            <dd>{form.name}</dd>
          </div>
          <div className="crm-inbox__fact">
            <dt>Channel</dt>
            <dd>{CHANNEL_LABELS[form.channel]}</dd>
          </div>
          <div className="crm-inbox__fact">
            <dt>Will be messaged</dt>
            <dd>{count.data ? `${eligible} lead(s)` : '…'}</dd>
          </div>
        </dl>

        {cap ? (
          <div className="crm-stack crm-stack--sm" aria-label="Sending capacity">
            <h3 className="crm-inbox__subhead">Sending capacity</h3>
            {!cap.connected ? (
              <div className="alert alert-warning crm-alert-tight crm-flush" role="alert">
                {CHANNEL_LABELS[form.channel]} is not connected. Ask an admin to connect it under Integrations.
              </div>
            ) : (
              <ul className="crm-inbox__activity">
                <li>
                  <span>
                    Speed: {cap.ratePerMinute} per minute
                    {estimate && eligible ? ` · ${formatMinutes(estimate.minutes)} for ${eligible}` : ''}
                  </span>
                  <span className="crm-small crm-muted">Set per channel under Integrations (Campaign speed).</span>
                </li>
                {cap.mode === 'simulated' ? (
                  <li>
                    <span>Simulated mode: nothing will really be sent.</span>
                  </li>
                ) : (
                  <li>
                    <span>
                      Daily limit: {cap.dailyLimit} · {cap.remainingToday} left today
                    </span>
                    {estimate && estimate.days > 1 ? (
                      <span className="crm-small crm-muted">This audience is larger than today’s room, so sending continues over about {estimate.days} days.</span>
                    ) : null}
                  </li>
                )}
                {cap.domain ? (
                  <li>
                    <span>{cap.domain.checked && cap.domain.status === 'verified' ? `Sending domain ${cap.domain.name} is verified.` : cap.domain.message}</span>
                  </li>
                ) : null}
              </ul>
            )}
            {domainBlocked ? (
              <div className="alert alert-danger crm-alert-tight crm-flush" role="alert">
                {cap.domain.message} Verify it in Resend before sending a campaign.
              </div>
            ) : null}
            <span className="crm-small crm-muted">
              The provider’s own limits (Resend’s rate limit, WhatsApp’s messaging tier) still apply. If it asks us to slow down, the campaign waits and resumes by itself.
            </span>
          </div>
        ) : null}

        <div className="crm-stack crm-stack--sm">
          <h3 className="crm-inbox__subhead">Send yourself a test</h3>
          <div className="crm-cluster crm-cluster--nowrap">
            <Form.Control aria-label={isEmail ? 'Test email address' : 'Test phone number'} placeholder={isEmail ? 'you@example.com' : '+919876543210'} value={to} onChange={(e) => setTo(e.target.value)} />
            <Button onClick={sendTest} loading={test.isPending} disabled={!draftId || !to.trim()}>
              Send test
            </Button>
          </div>
          {testResult ? (
            <div className={`alert alert-${testResult.ok ? 'success' : 'warning'} crm-alert-tight crm-flush`} role="status">
              {testResult.text}
            </div>
          ) : null}
        </div>

        {canSend ? (
          <div className="crm-stack crm-stack--sm">
            <h3 className="crm-inbox__subhead">Send</h3>
            <Button variant="primary" onClick={onStart} loading={busy === 'start'} disabled={!eligible || domainBlocked || Boolean(busy)}>
              Start sending now
            </Button>
            <FormField label="Or schedule it" className="crm-form-field--flush">
              <DateTimePicker value={when} onChange={setWhen} />
            </FormField>
            <Button onClick={() => onSchedule(when)} loading={busy === 'schedule'} disabled={!eligible || !when || domainBlocked || Boolean(busy)}>
              Schedule
            </Button>
            <span className="crm-small crm-muted">
              Messages go out in small batches within the provider’s limits. You can pause or cancel at any time.
            </span>
          </div>
        ) : null}
      </div>
    </div>
  );
}
