import { useState } from 'react';
import Form from 'react-bootstrap/Form';
import { Button, FormField, Modal } from '@/components/ui';
import { CHANNELS } from '@/features/communications/components/MessagePanel';
import { EmailEditor } from '@/features/communications/email-editor/EmailEditor';
import { designToHtml, designToText, normalizeDesign } from '@/features/communications/email-editor/blocks';
import { FROM_RECORDS, PLACEHOLDERS, SAMPLE_VALUES, fillSample } from '@/features/communications/placeholders';
import { fieldErrorsFromApi } from '@/lib/api/query';

export { PLACEHOLDERS, SAMPLE_VALUES, fillSample };

/** Create or edit a template. The channel is fixed once saved (the API refuses to change it). */
export function TemplateFormModal({ template, onClose, onSubmit }) {
  const editing = Boolean(template);
  const [values, setValues] = useState({
    name: template?.name ?? '',
    channel: template?.channel ?? 'whatsapp',
    subject: template?.subject ?? '',
    body: template?.body ?? '',
    whatsappTemplateName: template?.whatsappTemplateName ?? '',
    language: template?.language ?? 'en',
    active: template?.active ?? true,
  });
  // The designed (HTML) version of an email template. Optional: without it the email is sent as plain text.
  const [design, setDesign] = useState(template?.bodyHtml ? { editor: template.editor, blocks: template.blocks, html: template.bodyHtml } : null);
  const [errors, setErrors] = useState({});
  const set = (key) => (e) => setValues((v) => ({ ...v, [key]: e.target.value }));
  const isEmail = values.channel === 'email';

  async function handleSubmit() {
    const found = {};
    if (values.name.trim().length < 2) found.name = 'Enter a name (at least 2 characters)';
    if (isEmail && !values.subject.trim()) found.subject = 'Email templates need a subject';
    if (!values.body.trim()) found.body = 'Write the message text';
    setErrors(found);
    if (Object.keys(found).length) return;
    try {
      await onSubmit({
        name: values.name.trim(),
        channel: values.channel,
        subject: isEmail ? values.subject.trim() : undefined,
        body: values.body.trim(),
        ...(isEmail ? { bodyHtml: design?.html ?? '', blocks: design?.editor === 'blocks' ? design.blocks : null, editor: design ? design.editor : 'text' } : {}),
        whatsappTemplateName: !isEmail ? values.whatsappTemplateName.trim() || undefined : undefined,
        language: !isEmail ? values.language.trim() || undefined : undefined,
        active: values.active,
      });
    } catch (error) {
      setErrors(fieldErrorsFromApi(error));
    }
  }

  return (
    <Modal open title={editing ? `Edit ${template.name}` : 'New template'} onClose={onClose} onSubmit={handleSubmit} submitText={editing ? 'Save changes' : 'Create template'} size={isEmail && design ? 'xl' : undefined}>
      {errors._form ? (
        <div className="alert alert-danger" role="alert">
          {errors._form}
        </div>
      ) : null}
      <FormField label="Name" required error={errors.name}>
        <Form.Control value={values.name} maxLength={80} onChange={set('name')} />
      </FormField>
      <FormField label="Channel" help={editing ? 'The channel cannot be changed after the template is created.' : undefined}>
        <Form.Select value={values.channel} onChange={set('channel')} disabled={editing}>
          {CHANNELS.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Form.Select>
      </FormField>
      {isEmail ? (
        <FormField label="Subject" required error={errors.subject}>
          <Form.Control value={values.subject} maxLength={200} onChange={set('subject')} />
        </FormField>
      ) : null}
      <FormField label="Message" required error={errors.body} help={`Placeholders: ${PLACEHOLDERS.map((p) => `{{${p}}}`).join(', ')}. ${FROM_RECORDS.map((p) => `{{${p}}}`).join(', ')} are read from the lead’s visit, booking or payments; a message is not sent if the lead has none.`}>
        <Form.Control as="textarea" rows={5} value={values.body} maxLength={2000} onChange={set('body')} />
      </FormField>
      {isEmail ? (
        <div className="crm-stack crm-stack--sm">
          {design ? (
            <>
              <div className="crm-cluster crm-cluster--between">
                <span className="crm-strong">Designed email</span>
                <Button size="sm" variant="danger-outline" onClick={() => setDesign(null)}>
                  Remove design
                </Button>
              </div>
              <EmailEditor
                value={design}
                subject={values.subject}
                onChange={(next) => {
                  setDesign(next);
                  // The text above is the plain version for mail apps that cannot show HTML; keep it in step with the design.
                  if (next.editor === 'blocks') setValues((v) => ({ ...v, body: designToText(next.blocks) || v.body }));
                }}
              />
            </>
          ) : (
            <div className="crm-cluster crm-cluster--between">
              <span className="crm-small crm-muted">Sent as plain text. Add a design for a branded email with buttons and images.</span>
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
          )}
        </div>
      ) : null}
      {values.body.trim() && !design ? (
        <div className="crm-stack crm-stack--sm" aria-label="Preview">
          <div className="crm-small crm-strong">Preview (example values)</div>
          <div className="crm-bubble crm-bubble--out crm-prewrap">
            {isEmail && values.subject.trim() ? <div className="crm-strong">{fillSample(values.subject)}</div> : null}
            {fillSample(values.body)}
          </div>
        </div>
      ) : null}
      {!isEmail ? (
        <div className="crm-grid crm-grid--sm">
          <div className="crm-col-sm-8">
            <FormField label="Approved template name" optional error={errors.whatsappTemplateName} help="The template name in your Meta account. Needed to start a chat after 24 hours of silence.">
              <Form.Control value={values.whatsappTemplateName} maxLength={120} onChange={set('whatsappTemplateName')} />
            </FormField>
          </div>
          <div className="crm-col-sm-4">
            <FormField label="Language" optional error={errors.language}>
              <Form.Control value={values.language} maxLength={10} onChange={set('language')} />
            </FormField>
          </div>
        </div>
      ) : null}
      <Form.Check type="switch" id="template-active" label="Active (can be used for sending)" checked={values.active} onChange={(e) => setValues((v) => ({ ...v, active: e.target.checked }))} />
    </Modal>
  );
}
