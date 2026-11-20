import { useState } from 'react';
import Form from 'react-bootstrap/Form';
import { Link } from 'react-router-dom';
import { Button, FormField, StatusBadge } from '@/components/ui';
import { ROUTES } from '@/constants/routePaths';
import { useCreateTemplate, useTemplates } from '@/features/communications/hooks/useCommunications';
import { EmailEditor, VariablePicker } from '@/features/communications/email-editor/EmailEditor';
import { designToHtml, designToText, normalizeDesign } from '@/features/communications/email-editor/blocks';
import { fillSample, insertAtCaret } from '@/features/communications/placeholders';
import { can } from '@/lib/permissions/can';
import { useAuthStore } from '@/store/auth.store';

/** WhatsApp: pick an approved template. Email: subject plus a plain or designed body, with templates to start from. */
export function MessageStep({ form, onChange, onNotice }) {
  const permissions = useAuthStore((s) => s.permissions);
  const isEmail = form.channel === 'email';
  const templates = useTemplates({ channel: form.channel, active: true });
  const createTemplate = useCreateTemplate();
  const [templateName, setTemplateName] = useState('');
  const [saving, setSaving] = useState(false);
  const list = (templates.data?.data ?? []).filter((t) => isEmail || t.whatsappTemplateName);
  const chosen = list.find((t) => t.id === form.templateId);

  const patch = (change) => onChange({ ...form, ...change });
  const setDesign = (design) => patch({ design, bodyText: design?.editor === 'blocks' ? designToText(design.blocks) : form.bodyText });

  function loadTemplate(id) {
    const t = list.find((x) => x.id === id);
    if (!t) return;
    patch({
      subject: t.subject ?? '',
      bodyText: t.body,
      design: t.bodyHtml ? { editor: t.editor === 'blocks' ? 'blocks' : 'html', blocks: t.blocks, html: t.bodyHtml } : null,
    });
  }

  function insertIntoSubject(token) {
    const el = document.getElementById('campaign-subject');
    const { value } = insertAtCaret(el, form.subject, token);
    patch({ subject: value });
  }

  async function saveAsTemplate() {
    if (templateName.trim().length < 2) return onNotice('Give the template a name first.', 'danger');
    setSaving(true);
    try {
      await createTemplate.mutateAsync({
        name: templateName.trim(),
        channel: 'email',
        subject: form.subject,
        body: form.bodyText || 'See the designed email.',
        ...(form.design ? { bodyHtml: form.design.html, blocks: form.design.editor === 'blocks' ? form.design.blocks : null, editor: form.design.editor } : {}),
      });
      setTemplateName('');
      onNotice('Saved as an email template.');
    } catch (error) {
      onNotice(error.message, 'danger');
    } finally {
      setSaving(false);
    }
  }

  if (!isEmail) {
    return (
      <div className="crm-stack">
        <p className="crm-muted crm-flush">
          WhatsApp only lets a business start a chat with a message template that WhatsApp has approved. Choose one; its text is filled in for each lead.
        </p>
        <FormField label="WhatsApp template" required>
          <Form.Select value={form.templateId} onChange={(e) => patch({ templateId: e.target.value })} disabled={templates.isLoading}>
            <option value="">{templates.isLoading ? 'Loading…' : 'Choose a template'}</option>
            {list.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </Form.Select>
        </FormField>
        {!templates.isLoading && !list.length ? (
          <p className="crm-muted crm-flush">
            No template has an approved WhatsApp template name yet. Add one on the <Link to={ROUTES.templates}>Templates page</Link>.
          </p>
        ) : null}
        {chosen ? (
          <div className="crm-stack crm-stack--sm">
            <div className="crm-cluster crm-cluster--tight">
              <span className="crm-small crm-strong">Message</span>
              {chosen.approval ? <StatusBadge domain="templateApproval" value={chosen.approval.status} size="sm" /> : null}
            </div>
            <div className="crm-bubble crm-bubble--out crm-prewrap">{fillSample(chosen.body)}</div>
            <span className="crm-small crm-muted">Shown with example values. Each lead gets their own.</span>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div className="crm-stack">
      {list.length ? (
        <FormField label="Start from a template" optional>
          <Form.Select value="" onChange={(e) => loadTemplate(e.target.value)} aria-label="Start from a template">
            <option value="">Choose a template to copy from</option>
            {list.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </Form.Select>
        </FormField>
      ) : null}
      <FormField label="Subject" required>
        <Form.Control id="campaign-subject" value={form.subject} maxLength={200} onChange={(e) => patch({ subject: e.target.value })} />
      </FormField>
      <div className="crm-actions-end">
        <VariablePicker onPick={insertIntoSubject} label="Insert variable into the subject" />
      </div>

      {form.design ? (
        <>
          <div className="crm-cluster crm-cluster--between">
            <span className="crm-strong">Email design</span>
            <Button size="sm" variant="danger-outline" onClick={() => setDesign(null)}>
              Use plain text instead
            </Button>
          </div>
          <EmailEditor value={form.design} onChange={setDesign} subject={form.subject} showFooterInPreview />
        </>
      ) : (
        <>
          <FormField label="Message" required help="Plain text. Use the editor below for buttons, images and a branded layout.">
            <Form.Control as="textarea" rows={8} value={form.bodyText} maxLength={4000} onChange={(e) => patch({ bodyText: e.target.value })} />
          </FormField>
          <div>
            <Button
              size="sm"
              onClick={() => {
                const blocks = normalizeDesign(null);
                setDesign({ editor: 'blocks', blocks, html: designToHtml(blocks) });
              }}
            >
              Design this email
            </Button>
          </div>
        </>
      )}
      <p className="crm-small crm-muted crm-flush">An unsubscribe link is added to the bottom of every campaign email, and recipients who use it are never messaged again.</p>

      {can(permissions, 'template:manage') ? (
        <div className="crm-cluster crm-cluster--nowrap">
          <Form.Control aria-label="Template name" placeholder="Save as an email template…" value={templateName} maxLength={80} onChange={(e) => setTemplateName(e.target.value)} />
          <Button onClick={saveAsTemplate} loading={saving} disabled={!form.subject.trim()}>
            Save template
          </Button>
        </div>
      ) : null}
    </div>
  );
}
