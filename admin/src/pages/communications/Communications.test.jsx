import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MessagePanel } from '@/features/communications/components/MessagePanel';
import { ApiError } from '@/lib/api/http';
import { IntegrationsPage } from '@/pages/settings/IntegrationsPage';
import { lead as leadFixture, lookups } from '@/test/fixtures';
import { renderWithProviders } from '@/test/render';
import { InboxPage } from './InboxPage';
import { TemplatesPage } from './TemplatesPage';

vi.mock('@/features/communications/api/communications.api', () => ({
  communicationsApi: {
    inbox: vi.fn(), setStatus: vi.fn(), messages: vi.fn(), send: vi.fn(), markRead: vi.fn(), templates: vi.fn(),
    createTemplate: vi.fn(), updateTemplate: vi.fn(), deleteTemplate: vi.fn(), checkTemplateStatus: vi.fn(), resend: vi.fn(),
  },
}));
vi.mock('@/features/leads/api/leads.api', () => ({
  leadsApi: { get: vi.fn(), activities: vi.fn(), userOptions: vi.fn(), assign: vi.fn(), addNote: vi.fn() },
}));
vi.mock('@/features/settings/api/settings.api', () => ({ settingsApi: { lookups: vi.fn() } }));
vi.mock('@/features/integrations/api/integrations.api', () => ({
  integrationsApi: { list: vi.fn(), update: vi.fn(), test: vi.fn(), sendTest: vi.fn(), disconnect: vi.fn(), usage: vi.fn(), deliveryLogs: vi.fn(), webhookEvents: vi.fn() },
}));
const { communicationsApi } = await import('@/features/communications/api/communications.api');
const { integrationsApi } = await import('@/features/integrations/api/integrations.api');
const { leadsApi } = await import('@/features/leads/api/leads.api');
const { settingsApi } = await import('@/features/settings/api/settings.api');

const template = (over = {}) => ({ id: 't1', name: 'Welcome', channel: 'whatsapp', subject: null, body: 'Hi {{firstName}}', whatsappTemplateName: null, language: 'en', active: true, ...over });
const message = (over = {}) => ({ id: 'm1', leadId: 'l1', channel: 'whatsapp', direction: 'out', subject: null, body: 'Hello', status: 'sent', error: null, templateId: null, sentByName: 'Asha', read: true, createdAt: '2026-11-17T06:00:00.000Z', ...over });
const conversation = (over = {}) => ({ leadId: 'l1', leadName: 'Riya Sharma', leadCode: 'LD-000001', unread: 0, ownerId: null, ownerName: null, stageKey: 'new', priority: 'warm', status: 'open', channels: ['whatsapp'], last: { channel: 'whatsapp', direction: 'in', body: 'Is it available?', status: 'received', at: '2026-11-17T06:30:00.000Z' }, ...over });
const integration = (over = {}) => ({
  provider: 'whatsapp', label: 'WhatsApp Business (Cloud API)', modes: ['simulated', 'live'], mode: 'simulated', status: 'disconnected',
  config: { phoneNumberId: '', businessAccountId: '' }, configLabels: { phoneNumberId: 'Phone number ID', businessAccountId: 'Business account ID' },
  credentials: { accessToken: { label: 'Access token', set: false }, appSecret: { label: 'App secret', set: false } },
  missing: [], webhookPath: '/api/v1/webhooks/whatsapp/abc123', verifyToken: 'verify-me', connectedAt: null, lastTestedAt: null, lastError: null, updatedAt: '2026-11-17T06:00:00.000Z', ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  communicationsApi.markRead.mockResolvedValue({ data: { marked: 0 } });
  leadsApi.get.mockResolvedValue({ data: leadFixture({ id: 'l1', name: 'Riya Sharma', ownerId: null, ownerName: null }) });
  leadsApi.activities.mockResolvedValue({ data: [], meta: { total: 0 } });
  leadsApi.userOptions.mockResolvedValue({ data: [{ id: 'u2', name: 'Meera Joshi', roleName: 'Agent' }] });
  settingsApi.lookups.mockResolvedValue({ data: lookups });
});

describe('TemplatesPage: WhatsApp approval', () => {
  const approved = (over = {}) => template({ id: 't9', name: 'Promo', whatsappTemplateName: 'promo_v1', language: 'en_US', approval: { status: 'unverified', reason: null, checkedAt: null }, ...over });

  it('shows what WhatsApp decided about each approved template, with the rejection reason', async () => {
    communicationsApi.templates.mockResolvedValue({
      data: [approved(), approved({ id: 't10', name: 'Offer', approval: { status: 'rejected', reason: 'INVALID_FORMAT', checkedAt: '2026-11-17T06:00:00.000Z' } }), template({ id: 't11', name: 'Plain' })],
    });
    renderWithProviders(<TemplatesPage />);
    expect(await screen.findByText('Not checked')).toBeInTheDocument();
    expect(screen.getByText('Rejected')).toBeInTheDocument();
    expect(screen.getAllByText('INVALID_FORMAT').length).toBeGreaterThan(0);
    expect(screen.getAllByRole('button', { name: /Check WhatsApp status/ })).toHaveLength(2); // a template with no WhatsApp name has nothing to check
  });

  it('checks the status with WhatsApp and reports the answer, or why it could not', async () => {
    communicationsApi.templates.mockResolvedValue({ data: [approved()] });
    communicationsApi.checkTemplateStatus.mockResolvedValueOnce({ data: approved({ approval: { status: 'approved', reason: null, checkedAt: '2026-11-17T06:00:00.000Z' } }) });
    communicationsApi.checkTemplateStatus.mockRejectedValueOnce(new ApiError('WhatsApp is in simulated mode, so Meta cannot be asked.', { status: 409 }));
    renderWithProviders(<TemplatesPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Check WhatsApp status of Promo' }));
    await waitFor(() => expect(communicationsApi.checkTemplateStatus).toHaveBeenCalledWith('t9'));
    expect(await screen.findByText('Promo: approved by WhatsApp.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Check WhatsApp status of Promo' }));
    expect(await screen.findByText(/simulated mode, so Meta cannot be asked/)).toBeInTheDocument();
  });

  it('hides Check status from people who cannot manage templates', async () => {
    communicationsApi.templates.mockResolvedValue({ data: [approved()] });
    renderWithProviders(<TemplatesPage />, { permissions: ['communication:view'] });
    expect(await screen.findByText('Not checked')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Check WhatsApp status/ })).not.toBeInTheDocument();
  });
});

describe('TemplatesPage', () => {
  it('lists templates and filters by channel on the server', async () => {
    communicationsApi.templates.mockResolvedValue({ data: [template(), template({ id: 't2', name: 'Brochure', channel: 'email', subject: 'Your brochure', active: false })] });
    renderWithProviders(<TemplatesPage />);
    expect(screen.getByRole('status', { name: /loading templates/i })).toBeInTheDocument();
    expect(await screen.findByText('Welcome')).toBeInTheDocument();
    expect(screen.getByText('Your brochure')).toBeInTheDocument();
    expect(screen.getByText('Off')).toBeInTheDocument();
    expect(communicationsApi.templates).toHaveBeenCalledWith({});
    await userEvent.selectOptions(screen.getByLabelText('Filter by channel'), 'email');
    await waitFor(() => expect(communicationsApi.templates).toHaveBeenLastCalledWith({ channel: 'email' }));
  });

  it('shows empty, forbidden and error states', async () => {
    communicationsApi.templates.mockResolvedValueOnce({ data: [] });
    const a = renderWithProviders(<TemplatesPage />);
    expect(await screen.findByText('No templates yet')).toBeInTheDocument();
    a.unmount();
    communicationsApi.templates.mockRejectedValueOnce(new ApiError('no', { status: 403 }));
    const b = renderWithProviders(<TemplatesPage />);
    expect(await screen.findByText('You do not have access')).toBeInTheDocument();
    b.unmount();
    communicationsApi.templates.mockRejectedValueOnce(new ApiError('boom', { status: 500 }));
    renderWithProviders(<TemplatesPage />);
    expect(await screen.findByRole('button', { name: /try again|retry/i })).toBeInTheDocument();
  });

  it('hides editing controls without template:manage', async () => {
    communicationsApi.templates.mockResolvedValue({ data: [template()] });
    renderWithProviders(<TemplatesPage />, { permissions: ['communication:view'] });
    await screen.findByText('Welcome');
    expect(screen.queryByRole('button', { name: /new template|edit|delete/i })).not.toBeInTheDocument();
  });

  it('creates a template after client-side checks', async () => {
    communicationsApi.templates.mockResolvedValue({ data: [] });
    communicationsApi.createTemplate.mockResolvedValue({ data: template() });
    renderWithProviders(<TemplatesPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'New template' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create template' }));
    expect(await within(dialog).findByText(/Enter a name/)).toBeInTheDocument();
    expect(within(dialog).getByText(/Write the message text/)).toBeInTheDocument();
    expect(communicationsApi.createTemplate).not.toHaveBeenCalled();

    await userEvent.type(within(dialog).getByLabelText(/^name/i), 'Site visit reminder');
    await userEvent.click(within(dialog).getByLabelText(/^message/i)); // paste: typing treats braces as key syntax
    await userEvent.paste('Hi {{firstName}}, see you tomorrow');
    await userEvent.type(within(dialog).getByLabelText(/approved template name/i), 'visit_reminder');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create template' }));
    await waitFor(() => expect(communicationsApi.createTemplate).toHaveBeenCalledTimes(1));
    expect(communicationsApi.createTemplate.mock.calls[0][0]).toMatchObject({
      name: 'Site visit reminder', channel: 'whatsapp', body: 'Hi {{firstName}}, see you tomorrow', whatsappTemplateName: 'visit_reminder', language: 'en', active: true,
    });
    expect(communicationsApi.createTemplate.mock.calls[0][0].subject).toBeUndefined();
    expect(await screen.findByText('Template created.')).toBeInTheDocument();
  });

  it('requires an email subject and sends it only for email', async () => {
    communicationsApi.templates.mockResolvedValue({ data: [] });
    communicationsApi.createTemplate.mockResolvedValue({ data: template() });
    renderWithProviders(<TemplatesPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'New template' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.selectOptions(within(dialog).getByLabelText(/^channel/i), 'email');
    expect(within(dialog).queryByLabelText(/approved template name/i)).not.toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText(/^name/i), 'Brochure');
    await userEvent.type(within(dialog).getByLabelText(/^message/i), 'Attached.');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create template' }));
    expect(await within(dialog).findByText('Email templates need a subject')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText(/^subject/i), 'Your brochure');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create template' }));
    await waitFor(() => expect(communicationsApi.createTemplate).toHaveBeenCalledTimes(1));
    expect(communicationsApi.createTemplate.mock.calls[0][0]).toMatchObject({ channel: 'email', subject: 'Your brochure' });
    expect(communicationsApi.createTemplate.mock.calls[0][0].whatsappTemplateName).toBeUndefined();
  });

  it('shows a server error inside the dialog', async () => {
    communicationsApi.templates.mockResolvedValue({ data: [] });
    communicationsApi.createTemplate.mockRejectedValue(new ApiError('Validation failed', { status: 422, details: [{ path: 'body', message: 'Unknown placeholder: {{nmae}}.' }] }));
    renderWithProviders(<TemplatesPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'New template' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/^name/i), 'Typo');
    await userEvent.type(within(dialog).getByLabelText(/^message/i), 'Hi');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create template' }));
    expect(await within(dialog).findByText(/Unknown placeholder/)).toBeInTheDocument();
  });

  it('edits with the channel locked, and deletes after confirmation', async () => {
    communicationsApi.templates.mockResolvedValue({ data: [template()] });
    communicationsApi.updateTemplate.mockResolvedValue({ data: template() });
    communicationsApi.deleteTemplate.mockResolvedValue({ data: { ok: true } });
    renderWithProviders(<TemplatesPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Welcome' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText(/^channel/i)).toBeDisabled();
    const body = within(dialog).getByLabelText(/^message/i);
    await userEvent.clear(body);
    await userEvent.click(body);
    await userEvent.paste('Hello {{name}}');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(communicationsApi.updateTemplate).toHaveBeenCalledWith('t1', expect.objectContaining({ body: 'Hello {{name}}', channel: 'whatsapp' })));

    await userEvent.click(await screen.findByRole('button', { name: 'Delete Welcome' }));
    const confirm = await screen.findByRole('dialog');
    await userEvent.click(within(confirm).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(communicationsApi.deleteTemplate).toHaveBeenCalledWith('t1'));
    expect(await screen.findByText('Template deleted.')).toBeInTheDocument();
  });
});

describe('MessagePanel: failed and unconfirmed messages', () => {
  const renderPanel = (props = {}) => renderWithProviders(<MessagePanel leadId="l1" canSend {...props} />);
  const failed = (over = {}) => message({ id: 'f1', body: 'Please call me back', status: 'failed', error: 'Recipient not allowed', ...over });

  it('lets a person send a failed message again, and says so', async () => {
    communicationsApi.messages.mockResolvedValue({ data: [failed(), message({ id: 'ok', body: 'Fine one', status: 'sent' })], meta: { total: 2 } });
    communicationsApi.resend.mockResolvedValue({ data: failed({ status: 'sent', error: null }) });
    const onMessage = vi.fn();
    renderPanel({ onMessage });
    const button = await screen.findByRole('button', { name: /Send message again: Please call me back/ });
    expect(screen.getAllByRole('button', { name: /Send message again/ })).toHaveLength(1); // only the failed one
    await userEvent.click(button);
    await waitFor(() => expect(communicationsApi.resend).toHaveBeenCalledWith('f1'));
    await waitFor(() => expect(onMessage).toHaveBeenCalledWith('WhatsApp message sent again.'));
  });

  it('shows why a resend was refused instead of hiding it', async () => {
    communicationsApi.messages.mockResolvedValue({ data: [failed()], meta: { total: 1 } });
    communicationsApi.resend.mockRejectedValue(new ApiError('This lead has withdrawn WhatsApp consent, so no WhatsApp messages can be sent.', { status: 409 }));
    const onMessage = vi.fn();
    renderPanel({ onMessage });
    await userEvent.click(await screen.findByRole('button', { name: /Send message again/ }));
    await waitFor(() => expect(onMessage).toHaveBeenCalledWith('This lead has withdrawn WhatsApp consent, so no WhatsApp messages can be sent.', 'danger'));
  });

  it('offers no resend to people who cannot send, on archived leads, or for messages that did not fail', async () => {
    communicationsApi.messages.mockResolvedValue({ data: [failed()], meta: { total: 1 } });
    const a = renderPanel({ canSend: false });
    await screen.findByText('Please call me back');
    expect(screen.queryByRole('button', { name: /Send message again/ })).not.toBeInTheDocument();
    a.unmount();
    const b = renderPanel({ readOnly: true });
    await screen.findByText('Please call me back');
    expect(screen.queryByRole('button', { name: /Send message again/ })).not.toBeInTheDocument();
    b.unmount();
    communicationsApi.messages.mockResolvedValue({ data: [message({ id: 'q', body: 'Waiting one', status: 'queued', nextRetryAt: '2026-11-17T06:10:00.000Z' })], meta: { total: 1 } });
    renderPanel();
    await screen.findByText('Waiting one');
    expect(screen.queryByRole('button', { name: /Send message again/ })).not.toBeInTheDocument();
  });

  it('explains that an unconfirmed message is waiting so it is not sent twice', async () => {
    communicationsApi.messages.mockResolvedValue({
      data: [message({ id: 'u1', body: 'No answer yet', status: 'queued', unconfirmed: true, nextRetryAt: '2026-11-17T06:10:00.000Z', error: 'The provider did not answer in time. Waiting up to 10 minutes for WhatsApp to confirm before trying again.' })],
      meta: { total: 1 },
    });
    renderPanel();
    expect(await screen.findByText(/Waiting for the provider to confirm it before trying again, so it is not sent twice/)).toBeInTheDocument();
    expect(screen.getByText(/Waiting up to 10 minutes/)).toBeInTheDocument();
  });
});

describe('MessagePanel', () => {
  const renderPanel = (props = {}) => renderWithProviders(<MessagePanel leadId="l1" canSend {...props} />);

  it('shows the history oldest first with delivery state and failures, and marks the conversation read', async () => {
    communicationsApi.messages.mockResolvedValue({
      data: [
        message({ id: 'm3', body: 'Third (newest)', status: 'failed', error: 'Recipient not allowed', createdAt: '2026-11-17T08:00:00.000Z' }),
        message({ id: 'm2', direction: 'in', body: 'Customer reply', status: 'received', sentByName: null, createdAt: '2026-11-17T07:00:00.000Z' }),
        message({ id: 'm1', body: 'First (oldest)', status: 'delivered', createdAt: '2026-11-17T06:00:00.000Z' }),
      ],
      meta: { total: 3 },
    });
    renderPanel();
    const log = await screen.findByRole('log', { name: 'Messages' });
    const bubbles = within(log).getAllByText(/First \(oldest\)|Customer reply|Third \(newest\)/).map((n) => n.textContent);
    expect(bubbles).toEqual(['First (oldest)', 'Customer reply', 'Third (newest)']);
    expect(within(log).getByLabelText('Delivered')).toBeInTheDocument();
    expect(within(log).getByLabelText('Failed')).toBeInTheDocument();
    expect(within(log).getByText('Recipient not allowed')).toBeInTheDocument();
    expect(communicationsApi.messages).toHaveBeenCalledWith({ leadId: 'l1', limit: 50 });
    await waitFor(() => expect(communicationsApi.markRead).toHaveBeenCalledWith('l1'));
  });

  it('marks unread customer replies as read as soon as they are on screen (on opening, and again when a live reply lands)', async () => {
    communicationsApi.messages.mockResolvedValue({ data: [message({ id: 'm1', direction: 'in', body: 'first', status: 'received', read: false })], meta: { total: 1 } });
    renderPanel();
    await screen.findByText('first');
    // once when the panel opens, and once more because the loaded thread contains an unread reply
    await waitFor(() => expect(communicationsApi.markRead).toHaveBeenCalledTimes(2));
    expect(communicationsApi.markRead).toHaveBeenCalledWith('l1');
  });

  it('shows the empty and error states', async () => {
    communicationsApi.messages.mockResolvedValueOnce({ data: [], meta: { total: 0 } });
    const a = renderPanel();
    expect(await screen.findByText('No messages yet')).toBeInTheDocument();
    a.unmount();
    communicationsApi.messages.mockRejectedValueOnce(new ApiError('boom', { status: 500 }));
    renderPanel();
    expect(await screen.findByRole('button', { name: /try again|retry/i })).toBeInTheDocument();
  });

  it('sends typed WhatsApp text, checks for empty text, and clears the box', async () => {
    communicationsApi.messages.mockResolvedValue({ data: [], meta: { total: 0 } });
    communicationsApi.send.mockResolvedValue({ data: message() });
    const onMessage = vi.fn();
    renderPanel({ onMessage });
    await screen.findByText('No messages yet');
    await userEvent.click(screen.getByRole('button', { name: 'Send WhatsApp' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Write a message');
    expect(communicationsApi.send).not.toHaveBeenCalled();

    const box = screen.getByLabelText('Message');
    await userEvent.type(box, 'Can we meet on Saturday?');
    await userEvent.click(screen.getByRole('button', { name: 'Send WhatsApp' }));
    await waitFor(() => expect(communicationsApi.send).toHaveBeenCalledWith('l1', { channel: 'whatsapp', text: 'Can we meet on Saturday?' }));
    expect(onMessage).toHaveBeenCalledWith('WhatsApp message sent.');
    await waitFor(() => expect(box).toHaveValue(''));
  });

  it('needs a subject for typed email and sends it', async () => {
    communicationsApi.messages.mockResolvedValue({ data: [], meta: { total: 0 } });
    communicationsApi.send.mockResolvedValue({ data: message({ channel: 'email' }) });
    renderPanel();
    await screen.findByText('No messages yet');
    await userEvent.selectOptions(screen.getByLabelText('Channel'), 'email');
    await userEvent.type(screen.getByLabelText('Message'), 'Please find the brochure.');
    await userEvent.click(screen.getByRole('button', { name: 'Send Email' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Add a subject');
    await userEvent.type(screen.getByLabelText('Subject'), 'Brochure');
    await userEvent.click(screen.getByRole('button', { name: 'Send Email' }));
    await waitFor(() => expect(communicationsApi.send).toHaveBeenCalledWith('l1', { channel: 'email', text: 'Please find the brochure.', subject: 'Brochure' }));
  });

  it('sends a chosen template and previews it', async () => {
    communicationsApi.messages.mockResolvedValue({ data: [], meta: { total: 0 } });
    communicationsApi.templates.mockResolvedValue({ data: [template()] });
    communicationsApi.send.mockResolvedValue({ data: message() });
    renderPanel();
    await screen.findByText('No messages yet');
    await userEvent.click(screen.getByLabelText('Use a template'));
    await userEvent.click(screen.getByRole('button', { name: 'Send WhatsApp' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Choose a template');
    await userEvent.selectOptions(await screen.findByLabelText('Template'), 't1');
    expect(screen.getByText('Hi {{firstName}}')).toBeInTheDocument();
    expect(communicationsApi.templates).toHaveBeenCalledWith({ channel: 'whatsapp', active: true });
    await userEvent.click(screen.getByRole('button', { name: 'Send WhatsApp' }));
    await waitFor(() => expect(communicationsApi.send).toHaveBeenCalledWith('l1', { channel: 'whatsapp', templateId: 't1' }));
  });

  it('shows the reason when sending is refused', async () => {
    communicationsApi.messages.mockResolvedValue({ data: [], meta: { total: 0 } });
    communicationsApi.send.mockRejectedValue(new ApiError('WhatsApp is not connected. Ask an admin to connect it under Integrations.', { status: 409, code: 'NOT_CONNECTED' }));
    renderPanel();
    await screen.findByText('No messages yet');
    await userEvent.type(screen.getByLabelText('Message'), 'Hello');
    await userEvent.click(screen.getByRole('button', { name: 'Send WhatsApp' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('WhatsApp is not connected');
  });

  it('hides the composer when sending is not allowed or the lead is archived', async () => {
    communicationsApi.messages.mockResolvedValue({ data: [message()], meta: { total: 1 } });
    const a = renderPanel({ canSend: false });
    await screen.findByRole('log');
    expect(screen.queryByRole('button', { name: /send/i })).not.toBeInTheDocument();
    a.unmount();
    renderPanel({ readOnly: true });
    await screen.findByRole('log');
    expect(screen.queryByRole('button', { name: /send/i })).not.toBeInTheDocument();
  });
});

describe('InboxPage', () => {
  it('lists conversations with unread badges and opens one', async () => {
    communicationsApi.inbox.mockResolvedValue({ data: [conversation({ unread: 2 }), conversation({ leadId: 'l2', leadName: 'Karan Mehta', leadCode: 'LD-000002', last: { channel: 'email', direction: 'out', body: 'Brochure sent', status: 'sent', at: '2026-11-17T05:00:00.000Z' } })] });
    communicationsApi.messages.mockResolvedValue({ data: [message({ body: 'Thread body' })], meta: { total: 1 } });
    renderWithProviders(<InboxPage />);
    expect(await screen.findByText('Riya Sharma')).toBeInTheDocument();
    expect(screen.getByText('2 new')).toBeInTheDocument();
    expect(screen.getByText('You: Brochure sent')).toBeInTheDocument();
    expect(screen.getByText('Choose a conversation')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Open conversation with Riya Sharma' }));
    expect(await screen.findByText('Thread body')).toBeInTheDocument();
    expect(communicationsApi.messages).toHaveBeenCalledWith({ leadId: 'l1', limit: 50 });
    await waitFor(() => expect(communicationsApi.markRead).toHaveBeenCalledWith('l1'));
    expect(await screen.findByRole('link', { name: 'Open full lead' })).toHaveAttribute('href', '/leads/l1');
    expect(screen.getByRole('button', { name: 'Send WhatsApp' })).toBeInTheDocument();
  });

  it('is read-only without communication:send, and shows empty and error states', async () => {
    communicationsApi.inbox.mockResolvedValueOnce({ data: [conversation()] });
    communicationsApi.messages.mockResolvedValue({ data: [message()], meta: { total: 1 } });
    const a = renderWithProviders(<InboxPage />, { permissions: ['communication:view'] });
    await userEvent.click(await screen.findByRole('button', { name: /Open conversation with Riya/ }));
    await screen.findByRole('log');
    expect(screen.queryByRole('button', { name: /send/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Open full lead' })).not.toBeInTheDocument(); // no lead:view
    a.unmount();

    communicationsApi.inbox.mockResolvedValueOnce({ data: [] });
    const b = renderWithProviders(<InboxPage />);
    expect(await screen.findByText('No conversations yet')).toBeInTheDocument();
    b.unmount();
    communicationsApi.inbox.mockRejectedValueOnce(new ApiError('boom', { status: 500 }));
    renderWithProviders(<InboxPage />);
    expect(await screen.findByRole('button', { name: /try again|retry/i })).toBeInTheDocument();
  });
});

describe('IntegrationsPage', () => {
  const lists = (...items) => integrationsApi.list.mockResolvedValue({ data: items });

  it('shows each provider with status, webhook URL and verify token, without any secret values', async () => {
    lists(integration(), integration({ provider: 'email', label: 'Email (Resend)', modes: ['simulated', 'live'], status: 'connected', connectedAt: '2026-11-17T06:00:00.000Z', configLabels: { fromEmail: 'From email' }, config: { fromEmail: '' }, credentials: { apiKey: { label: 'API key', set: true } }, webhookPath: null, verifyToken: null }));
    renderWithProviders(<IntegrationsPage />);
    const wa = await screen.findByTestId('integration-whatsapp');
    expect(within(wa).getByText('Not connected')).toBeInTheDocument();
    expect(within(wa).getByText(/\/api\/v1\/webhooks\/whatsapp\/abc123/)).toBeInTheDocument();
    expect(within(wa).getByText('verify-me')).toBeInTheDocument();
    const email = screen.getByTestId('integration-email');
    expect(within(email).getByText('Simulated, not connected')).toBeInTheDocument();
    expect(within(email).queryByText(/Webhook URL/)).not.toBeInTheDocument();
    expect(within(email).getByLabelText('API key')).toHaveValue(''); // a saved secret is never echoed
    expect(within(email).getByText('Saved. Leave blank to keep it.')).toBeInTheDocument();
  });

  it('saves mode, settings and only the credentials that were typed', async () => {
    lists(integration());
    integrationsApi.update.mockResolvedValue({ data: integration() });
    renderWithProviders(<IntegrationsPage />);
    const card = await screen.findByTestId('integration-whatsapp');
    await userEvent.selectOptions(within(card).getByLabelText('Mode'), 'live');
    await userEvent.type(within(card).getByLabelText('Phone number ID'), '12345');
    await userEvent.type(within(card).getByLabelText('Access token'), 'EAAB-token');
    await userEvent.click(within(card).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(integrationsApi.update).toHaveBeenCalledTimes(1));
    expect(integrationsApi.update).toHaveBeenCalledWith('whatsapp', { mode: 'live', config: { phoneNumberId: '12345', businessAccountId: '' }, credentials: { accessToken: 'EAAB-token' } });
    expect(await within(card).findByText(/Saved\. Test the connection/)).toBeInTheDocument();
    expect(within(card).getByLabelText('Access token')).toHaveValue(''); // cleared after saving
  });

  it('removes a saved credential only when asked, and can undo that', async () => {
    lists(integration({ credentials: { accessToken: { label: 'Access token', set: true }, appSecret: { label: 'App secret', set: true } } }));
    integrationsApi.update.mockResolvedValue({ data: integration() });
    renderWithProviders(<IntegrationsPage />);
    const card = await screen.findByTestId('integration-whatsapp');
    await userEvent.click(within(card).getByRole('button', { name: 'Remove Access token' }));
    expect(within(card).getByText('Will be removed when you save.')).toBeInTheDocument();
    await userEvent.click(within(card).getByRole('button', { name: 'Remove App secret' }));
    await userEvent.click(within(card).getByRole('button', { name: 'Keep App secret' }));
    await userEvent.click(within(card).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(integrationsApi.update).toHaveBeenCalledTimes(1));
    expect(integrationsApi.update.mock.calls[0][1].credentials).toEqual({ accessToken: null });
  });

  it('tests the connection and shows a failure reason', async () => {
    lists(integration({ status: 'error', lastError: 'Connection failed (401: Invalid OAuth access token)' }));
    integrationsApi.test.mockRejectedValue(new ApiError('Could not run the test', { status: 500 }));
    renderWithProviders(<IntegrationsPage />);
    const card = await screen.findByTestId('integration-whatsapp');
    expect(within(card).getByText('Connection failed (401: Invalid OAuth access token)')).toBeInTheDocument();
    await userEvent.click(within(card).getByRole('button', { name: 'Test connection' }));
    expect(await within(card).findByText('Could not run the test')).toBeInTheDocument();
    expect(integrationsApi.test).toHaveBeenCalledWith('whatsapp');
  });

  it('disconnects a connected provider and hides the button when nothing is connected', async () => {
    lists(integration({ status: 'connected' }), integration({ provider: 'google_leads', label: 'Google Ads lead forms', modes: ['live'], mode: 'live', configLabels: {}, config: {}, credentials: { webhookKey: { label: 'Webhook key', set: false } }, verifyToken: null }));
    integrationsApi.disconnect.mockResolvedValue({ data: integration() });
    renderWithProviders(<IntegrationsPage />);
    const wa = await screen.findByTestId('integration-whatsapp');
    expect(within(screen.getByTestId('integration-google_leads')).queryByRole('button', { name: 'Disconnect' })).not.toBeInTheDocument();
    expect(within(screen.getByTestId('integration-google_leads')).queryByLabelText('Mode')).not.toBeInTheDocument(); // single mode
    await userEvent.click(within(wa).getByRole('button', { name: 'Disconnect' }));
    await waitFor(() => expect(integrationsApi.disconnect).toHaveBeenCalledWith('whatsapp'));
    expect(await within(wa).findByText(/Disconnected and credentials removed/)).toBeInTheDocument();
  });

  it('lists what is still missing for live use', async () => {
    lists(integration({ mode: 'live', missing: ['phoneNumberId', 'appSecret'] }));
    renderWithProviders(<IntegrationsPage />);
    expect(await screen.findByText('Still needed for live use: phoneNumberId, appSecret')).toBeInTheDocument();
  });

  it('shows only the settings that belong to the chosen email method, and managed-by-environment credentials as locked', async () => {
    lists(
      integration({
        provider: 'email',
        label: 'Email',
        configLabels: { provider: 'Sending method', fromEmail: 'From email', smtpHost: 'SMTP host' },
        config: { provider: 'resend', fromEmail: '', smtpHost: '' },
        credentials: { apiKey: { label: 'Resend API key', set: true, source: 'environment' }, smtpPass: { label: 'SMTP password', set: false, source: null } },
        fields: {
          provider: { options: [['resend', 'Resend (API)'], ['smtp', 'SMTP server']] },
          smtpHost: { showWhen: { provider: 'smtp' } },
          apiKey: { showWhen: { provider: 'resend' } },
          smtpPass: { showWhen: { provider: 'smtp' } },
        },
        webhookPath: null,
        verifyToken: null,
      }),
    );
    renderWithProviders(<IntegrationsPage />);
    const card = await screen.findByTestId('integration-email');
    expect(within(card).queryByLabelText('SMTP host')).not.toBeInTheDocument();
    expect(within(card).getByLabelText('Resend API key')).toBeDisabled();
    expect(within(card).getByText(/Managed by the server environment/)).toBeInTheDocument();
    expect(within(card).queryByRole('button', { name: /Remove Resend API key/ })).not.toBeInTheDocument();
    await userEvent.selectOptions(within(card).getByLabelText('Sending method'), 'smtp');
    expect(within(card).getByLabelText('SMTP host')).toBeInTheDocument();
    expect(within(card).getByLabelText('SMTP password')).toBeInTheDocument();
    expect(within(card).queryByLabelText('Resend API key')).not.toBeInTheDocument();
  });

  it('does not let the browser autofill a saved email or password into the provider settings', async () => {
    lists(integration({ configLabels: { dailyLimit: 'Daily message limit' }, config: { dailyLimit: '' } }));
    renderWithProviders(<IntegrationsPage />);
    const card = await screen.findByTestId('integration-whatsapp');
    expect(within(card).getByLabelText('Daily message limit')).toHaveAttribute('autocomplete', 'off');
    expect(within(card).getByLabelText('Access token')).toHaveAttribute('autocomplete', 'new-password');
  });

  it('shows sender details and webhook health, and says so when no webhook call has arrived', async () => {
    lists(
      integration({
        status: 'connected',
        sender: { displayPhoneNumber: '+91 90000 11111', verifiedName: 'Acme Realty', qualityRating: 'GREEN' },
        webhook: { lastEventAt: null, processed24h: 0, failed24h: 0, rejected24h: 2 },
        dailyLimit: 1000,
      }),
    );
    renderWithProviders(<IntegrationsPage />);
    const card = await screen.findByTestId('integration-whatsapp');
    expect(within(card).getByText('Acme Realty')).toBeInTheDocument();
    expect(within(card).getByText('+91 90000 11111')).toBeInTheDocument();
    expect(within(card).getByText('None yet')).toBeInTheDocument();
    expect(within(card).getByText(/2 rejected/)).toBeInTheDocument();
    expect(within(card).getByText('Daily limit: 1000 messages')).toBeInTheDocument();
  });

  it('sends a test message and reports honestly whether anything was sent', async () => {
    lists(integration({ status: 'connected' }));
    integrationsApi.sendTest.mockResolvedValueOnce({ data: { status: 'simulated', delivered: false, message: 'Simulated mode is on, so nothing was sent.' } });
    integrationsApi.sendTest.mockRejectedValueOnce(new ApiError('The test message was not sent: Not in allowed list', { status: 502 }));
    renderWithProviders(<IntegrationsPage />);
    const card = await screen.findByTestId('integration-whatsapp');
    const send = within(card).getByRole('button', { name: 'Send test' });
    expect(send).toBeDisabled();
    await userEvent.type(within(card).getByLabelText(/Send a test message/), '+919876543210');
    await userEvent.click(send);
    expect(await within(card).findByText('Simulated mode is on, so nothing was sent.')).toHaveAttribute('role', 'status');
    expect(integrationsApi.sendTest).toHaveBeenCalledWith('whatsapp', { to: '+919876543210' });
    await userEvent.click(within(card).getByRole('button', { name: 'Send test' }));
    expect(await within(card).findByText(/Not in allowed list/)).toHaveAttribute('role', 'alert');
  });

  it('does not offer a test message until the connection works', async () => {
    lists(integration({ status: 'disconnected' }));
    renderWithProviders(<IntegrationsPage />);
    await screen.findByTestId('integration-whatsapp');
    expect(screen.queryByRole('button', { name: 'Send test' })).not.toBeInTheDocument();
  });

  it('shows the delivery log with the failure reason, in a scrolling table, starting on failures only', async () => {
    lists(integration());
    integrationsApi.deliveryLogs.mockResolvedValue({
      data: [
        {
          id: 'd1', at: '2026-11-17T06:00:00.000Z', channel: 'whatsapp', provider: 'whatsapp', event: 'failed', source: 'send', attempt: 1, providerMessageId: null,
          error: 'Recipient phone number not in allowed list', errorCode: '131030', communicationId: 'c1', lead: { id: 'l1', name: 'Riya Sharma', code: 'LD-000001' },
        },
      ],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1, hasNext: false, hasPrev: false },
    });
    renderWithProviders(<IntegrationsPage />);
    await userEvent.click(await screen.findByRole('tab', { name: 'Delivery log' }));
    expect(await screen.findByText('Recipient phone number not in allowed list (131030)')).toBeInTheDocument();
    expect(screen.getByText('Riya Sharma (LD-000001)')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Delivery log' })).toHaveClass('crm-table-scroll');
    expect(integrationsApi.deliveryLogs).toHaveBeenLastCalledWith({ page: 1, limit: 20, channel: '', failuresOnly: 'true' });
    await userEvent.click(screen.getByLabelText(/Failures and retries only/));
    await waitFor(() => expect(integrationsApi.deliveryLogs).toHaveBeenLastCalledWith({ page: 1, limit: 20, channel: '', failuresOnly: '' }));
  });

  it('shows rejected webhook calls and usage against the daily limit', async () => {
    lists(integration());
    integrationsApi.webhookEvents.mockResolvedValue({
      data: [{ id: 'w1', at: '2026-11-17T06:00:00.000Z', provider: 'whatsapp', kind: 'request', result: 'rejected', error: 'Invalid signature', attempts: 1, duplicates: 0, processedAt: null }],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1, hasNext: false, hasPrev: false },
    });
    integrationsApi.usage.mockResolvedValue({
      data: [
        { channel: 'whatsapp', status: 'connected', mode: 'live', limit: 1000, usedToday: 40, remainingToday: 960, failedToday: 3, simulatedToday: 0, waitingForRetry: 1, last7Days: { sent: 30, failed: 3 } },
        { channel: 'email', status: 'connected', mode: 'simulated', limit: 1000, usedToday: 0, remainingToday: 1000, failedToday: 0, simulatedToday: 5, waitingForRetry: 0, last7Days: { simulated: 5 } },
      ],
    });
    renderWithProviders(<IntegrationsPage />);
    await userEvent.click(await screen.findByRole('tab', { name: 'Webhook events' }));
    expect(await screen.findByText('Invalid signature')).toBeInTheDocument();
    expect(within(screen.getByRole('table')).getByText('Rejected')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'Usage' }));
    expect(await screen.findByText('40 / 1000')).toBeInTheDocument();
    expect(screen.getByText('Simulated mode: not counted')).toBeInTheDocument();
    expect(screen.getByText('1 waiting for a retry')).toBeInTheDocument();
  });

  it('shows loading and error states', async () => {
    integrationsApi.list.mockResolvedValueOnce({ data: [] });
    const a = renderWithProviders(<IntegrationsPage />);
    expect(screen.getByRole('status', { name: /loading integrations/i })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('status', { name: /loading integrations/i })).not.toBeInTheDocument());
    a.unmount();
    integrationsApi.list.mockRejectedValueOnce(new ApiError('no', { status: 403 }));
    renderWithProviders(<IntegrationsPage />);
    expect(await screen.findByText('You do not have access')).toBeInTheDocument();
  });
});
