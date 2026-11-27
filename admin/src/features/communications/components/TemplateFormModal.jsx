import { useRef, useState } from 'react';
import Form from 'react-bootstrap/Form';
import { Palette } from 'react-bootstrap-icons';
import { Button, FormField, Modal } from '@/components/ui';
import { CHANNELS } from '@/features/communications/components/MessagePanel';
import { PlaceholderPanel } from '@/features/communications/components/PlaceholderPanel';
import { EmailEditor } from '@/features/communications/email-editor/EmailEditor';
import { designToHtml, designToText, normalizeDesign } from '@/features/communications/email-editor/blocks';
import { PLACEHOLDERS, SAMPLE_VALUES, fillSample, insertAtCaret, unknownPlaceholders } from '@/features/communications/placeholders';
import { fieldErrorsFromApi } from '@/lib/api/query';
import './TemplateFormModal.css';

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
  const bodyRef = useRef(null);
  const unknown = [...new Set([...unknownPlaceholders(values.body), ...(isEmail ? unknownPlaceholders(values.subject) : [])])];

  /** Puts a placeholder where the cursor is in the message (at the end if it was never clicked), and keeps the cursor after it. */
  function insertToken(token) {
    const field = bodyRef.current;
    const { value, caret } = insertAtCaret(field, values.body, token);
    if (value.length > 2000) return; // the message limit is 2000 characters
    setValues((v) => ({ ...v, body: value }));
    requestAnimationFrame(() => {
      field?.focus();
      field?.setSelectionRange(caret, caret);
    });
  }

  async function handleSubmit() {
    const found = {};
    if (values.name.trim().length < 2) found.name = 'Enter a name (at least 2 characters)';
    if (isEmail && !values.subject.trim()) found.subject = 'Email templates need a subject';
    if (!values.body.trim()) found.body = 'Write the message text';
    else if (unknown.length) found.body = `Unknown placeholder: ${unknown.map((u) => `{{${u}}}`).join(', ')}. Use the placeholders listed below.`;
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
    <Modal open title={editing ? `Edit ${template.name}` : 'New template'} onClose={onClose} onSubmit={handleSubmit} submitText={editing ? 'Save changes' : 'Create template'} size={isEmail && design ? 'xl' : 'lg'} dialogClassName="crm-tpl-modal">
      <div className={`crm-tpl-layout${design ? ' crm-tpl-layout--wide' : ''}`}>
      <div className="crm-tpl-form">
      {errors._form ? (
        <div className="alert alert-danger" role="alert">
          {errors._form}
        </div>
      ) : null}
      <div className="crm-tpl-form__top">
      <FormField label="Name" required error={errors.name} className="crm-form-field--flush">
        <Form.Control value={values.name} maxLength={80} placeholder="e.g. Site visit reminder" onChange={set('name')} />
      </FormField>
      <FormField label="Channel" help={editing ? 'The channel cannot be changed after the template is created.' : undefined} className="crm-form-field--flush">
        <Form.Select value={values.channel} onChange={set('channel')} disabled={editing}>
          {CHANNELS.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Form.Select>
      </FormField>
      </div>
      {isEmail ? (
        <FormField label="Subject" required error={errors.subject}>
          <Form.Control value={values.subject} maxLength={200} onChange={set('subject')} />
        </FormField>
      ) : null}
      <FormField label="Message" required error={errors.body} className="crm-form-field--flush">
        <Form.Control as="textarea" ref={bodyRef} rows={6} placeholder="Hello, write your message here…" className="crm-tpl-form__message" value={values.body} maxLength={2000} onChange={set('body')} />
      </FormField>
      <span className="crm-tpl-form__count">{values.body.length} / 2000</span>
      <PlaceholderPanel onInsert={insertToken} unknown={unknown} />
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
            <section className="crm-tpl-design" aria-label="Email design">
              <span className="crm-tpl-design__icon" aria-hidden>
                <Palette />
              </span>
              <div className="crm-tpl-design__text">
                <h3 className="crm-tpl-design__title">Email design</h3>
                <p className="crm-small crm-muted crm-flush">Create a branded email with your company logo, colors, images and buttons.</p>
                <p className="crm-small crm-muted crm-flush">Without a design, the email is sent as plain text.</p>
              </div>
              <div className="crm-tpl-design__action">
                <Button
                  variant="primary"
                  icon={<Palette aria-hidden />}
                  onClick={() => {
                    const blocks = normalizeDesign(null);
                    setDesign({ editor: 'blocks', blocks, html: designToHtml(blocks) });
                  }}
                >
                  Design this email
                </Button>
              </div>
            </section>
          )}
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
      </div>
      {design ? null : (
        <aside className="crm-tpl-side">
          {values.body.trim() ? (
        <section className="crm-tpl-preview" aria-label="Preview">
          <h3 className="crm-tpl-preview__title">{isEmail ? 'Email preview' : 'Message preview'} <span className="crm-normal crm-muted crm-small">(example values)</span></h3>
          <div className="crm-tpl-preview__stage">
            <div className={`crm-tpl-preview__mail${isEmail ? '' : ' crm-tpl-preview__mail--chat'}`}>
              {isEmail && values.subject.trim() ? <div className="crm-tpl-preview__subject">{fillSample(values.subject)}</div> : null}
              <div className="crm-tpl-preview__text">{fillSample(values.body)}</div>
            </div>
          </div>
        </section>
          ) : (
            <p className="crm-tpl-side__empty">Your message preview appears here as you type.</p>
          )}
        </aside>
      )}
      </div>
    </Modal>
  );
}
