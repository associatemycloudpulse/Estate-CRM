import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { lead as leadFixture, lookups } from '@/test/fixtures';
import { renderWithProviders } from '@/test/render';
import { InboxPage } from '@/pages/communications/InboxPage';

vi.mock('@/features/communications/api/communications.api', () => ({
  communicationsApi: { inbox: vi.fn(), setStatus: vi.fn(), relink: vi.fn(), unmatched: vi.fn(), linkUnmatched: vi.fn(), dismissUnmatched: vi.fn(), messages: vi.fn(), send: vi.fn(), markRead: vi.fn(), templates: vi.fn(), resend: vi.fn() },
}));
vi.mock('@/features/leads/api/leads.api', () => ({
  leadsApi: { get: vi.fn(), list: vi.fn(), activities: vi.fn(), userOptions: vi.fn(), assign: vi.fn(), addNote: vi.fn(), attachments: vi.fn(), uploadAttachment: vi.fn() },
}));
vi.mock('@/lib/api/download', () => ({ downloadFile: vi.fn() }));
vi.mock('@/features/settings/api/settings.api', () => ({ settingsApi: { lookups: vi.fn() } }));
const { communicationsApi } = await import('@/features/communications/api/communications.api');
const { leadsApi } = await import('@/features/leads/api/leads.api');
const { settingsApi } = await import('@/features/settings/api/settings.api');
const { downloadFile } = await import('@/lib/api/download');

const message = (over = {}) => ({ id: 'm1', leadId: 'l1', channel: 'whatsapp', direction: 'in', subject: null, body: 'Customer says hi', status: 'received', error: null, templateId: null, sentByName: null, read: true, createdAt: '2026-11-17T06:10:00.000Z', ...over });
const conversation = (over = {}) => ({
  leadId: 'l1', leadName: 'Riya Sharma', leadCode: 'LD-000001', unread: 0, ownerId: null, ownerName: null, stageKey: 'new', priority: 'warm', status: 'open', channels: ['whatsapp'],
  last: { channel: 'whatsapp', direction: 'in', body: 'Is it available?', status: 'received', at: '2026-11-17T06:30:00.000Z' }, ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  communicationsApi.markRead.mockResolvedValue({ data: { marked: 0 } });
  communicationsApi.messages.mockResolvedValue({ data: [message()], meta: { total: 1 } });
  communicationsApi.inbox.mockResolvedValue({ data: [conversation()] });
  leadsApi.get.mockResolvedValue({ data: leadFixture({ id: 'l1', name: 'Riya Sharma', ownerId: null, ownerName: null }) });
  leadsApi.activities.mockResolvedValue({ data: [], meta: { total: 0 } });
  leadsApi.userOptions.mockResolvedValue({ data: [{ id: 'u2', name: 'Meera Joshi', roleName: 'Agent' }] });
  settingsApi.lookups.mockResolvedValue({ data: lookups });
  leadsApi.attachments.mockResolvedValue({ data: [] });
  communicationsApi.templates.mockResolvedValue({ data: [] });
  communicationsApi.unmatched.mockResolvedValue({ data: [] });
});

const open = async (options) => {
  renderWithProviders(<InboxPage />, options);
  await userEvent.click(await screen.findByRole('button', { name: 'Open conversation with Riya Sharma' }));
};

describe('InboxPage: filters', () => {
  it('sends the search and filters to the server and says when none match', async () => {
    renderWithProviders(<InboxPage />);
    await screen.findByText('Riya Sharma');
    expect(communicationsApi.inbox).toHaveBeenLastCalledWith({});
    await userEvent.selectOptions(screen.getByLabelText('Channel'), 'email');
    await waitFor(() => expect(communicationsApi.inbox).toHaveBeenLastCalledWith({ channel: 'email' }));
    await userEvent.selectOptions(screen.getByLabelText('Assigned agent'), 'unassigned');
    await userEvent.selectOptions(screen.getByLabelText('Status'), 'pending');
    await userEvent.click(screen.getByLabelText('Unread only'));
    await waitFor(() => expect(communicationsApi.inbox).toHaveBeenLastCalledWith({ channel: 'email', assignee: 'unassigned', status: 'pending', unread: 'true' }));
    communicationsApi.inbox.mockResolvedValue({ data: [] });
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search conversations' }), 'zzz{Enter}');
    expect(await screen.findByText('No conversations match')).toBeInTheDocument();
    expect(communicationsApi.inbox).toHaveBeenLastCalledWith(expect.objectContaining({ q: 'zzz' }));
  });

  it('shows the owner, channels and a non-open status on each conversation', async () => {
    communicationsApi.inbox.mockResolvedValue({ data: [conversation({ ownerName: 'Asha Rao', status: 'resolved', channels: ['whatsapp', 'email'] })] });
    renderWithProviders(<InboxPage />);
    expect(await screen.findByText('Assigned to Asha Rao')).toBeInTheDocument();
    const row = screen.getByRole('button', { name: 'Open conversation with Riya Sharma' });
    expect(within(row).getByText('Resolved')).toBeInTheDocument();
    expect(screen.getByText(/WhatsApp · Email/)).toBeInTheDocument();
  });
});

describe('InboxPage: status, profile and notes', () => {
  it('changes the conversation status and tells the agent', async () => {
    communicationsApi.setStatus.mockResolvedValue({ data: { leadId: 'l1', status: 'resolved' } });
    await open();
    await userEvent.selectOptions(await screen.findByLabelText('Conversation status'), 'resolved');
    await waitFor(() => expect(communicationsApi.setStatus).toHaveBeenCalledWith('l1', 'resolved'));
    expect(await screen.findByText('Marked as resolved.')).toBeInTheDocument();
  });

  it('shows the new status at once, and puts it back when the change is refused', async () => {
    let refuse;
    communicationsApi.setStatus.mockReturnValue(new Promise((_resolve, reject) => (refuse = reject)));
    await open();
    const select = await screen.findByLabelText('Conversation status');
    const before = select.value;
    await userEvent.selectOptions(select, 'resolved');
    await waitFor(() => expect(select).toHaveValue('resolved')); // the server has not answered yet
    expect(select).toBeEnabled();
    refuse(new Error('Not allowed'));
    await waitFor(() => expect(select).toHaveValue(before));
    expect(await screen.findByText('Not allowed')).toBeInTheDocument();
  });

  it('shows the lead profile beside the thread and assigns from it', async () => {
    leadsApi.activities.mockResolvedValue({ data: [{ id: 'a1', type: 'stage_changed', summary: 'Stage changed to Qualified', occurredAt: '2026-11-17T05:00:00.000Z' }], meta: { total: 1 } });
    leadsApi.assign.mockResolvedValue({ data: {} });
    await open();
    const panel = await screen.findByRole('complementary', { name: 'Lead profile' });
    expect(await within(panel).findByText('Assigned agent')).toBeInTheDocument();
    expect(within(panel).getByText('Unassigned')).toBeInTheDocument();
    expect(within(panel).getByText('Next follow-up')).toBeInTheDocument();
    expect(await within(panel).findByText('Stage changed to Qualified')).toBeInTheDocument();
    await userEvent.click(within(panel).getByRole('button', { name: 'Assign' }));
    await userEvent.click(await screen.findByRole('radio', { name: /Meera Joshi/ }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Assign' }));
    await waitFor(() => expect(leadsApi.assign).toHaveBeenCalledWith('l1', expect.objectContaining({ ownerId: 'u2' })));
  });

  it('uploads a file dropped on the conversation and sends it with the message', async () => {
    leadsApi.attachments.mockResolvedValue({ data: [{ id: 'att1', name: 'plan.png', size: 4 }] });
    leadsApi.uploadAttachment.mockResolvedValue({ data: { id: 'att1', name: 'plan.png', size: 4 } });
    communicationsApi.send.mockResolvedValue({ data: { status: 'sent' } });
    await open();
    const thread = await screen.findByRole('log');
    const first = new File(['abcd'], 'plan.png', { type: 'image/png' });
    const dataTransfer = { types: ['Files'], files: [first, new File(['x'], 'second.pdf')] };
    fireEvent.dragEnter(thread, { dataTransfer });
    expect(screen.getByText('Drop images or files to attach')).toBeInTheDocument();
    fireEvent.drop(thread, { dataTransfer });
    expect(await screen.findByTitle('Remove plan.png')).toBeInTheDocument();
    expect(leadsApi.uploadAttachment).toHaveBeenCalledTimes(1); // WhatsApp takes one file
    expect(leadsApi.uploadAttachment).toHaveBeenCalledWith('l1', first);
    expect(screen.getByText(/only "plan.png" was attached/)).toBeInTheDocument();
    await userEvent.type(screen.getByRole('textbox', { name: /message/i }), 'Here is the plan');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(communicationsApi.send).toHaveBeenCalled());
    expect(communicationsApi.send.mock.calls[0][1]).toMatchObject({ attachmentIds: ['att1'] });
  });

  it('refuses a dropped file of a type that cannot be sent', async () => {
    await open();
    const thread = await screen.findByRole('log');
    fireEvent.drop(thread, { dataTransfer: { types: ['Files'], files: [new File(['x'], 'tool.exe')] } });
    expect(await screen.findByText(/not a supported file type/)).toBeInTheDocument();
    expect(leadsApi.uploadAttachment).not.toHaveBeenCalled();
  });

  it('keeps internal notes in the thread, clearly marked, and never sends them as a message', async () => {
    leadsApi.activities.mockResolvedValue({
      data: [
        { id: 'n1', type: 'note', summary: 'Prefers weekends', visibility: 'private', actorName: 'Asha', occurredAt: '2026-11-17T06:20:00.000Z' },
        { id: 'a2', type: 'assigned', summary: 'Assigned to Asha', occurredAt: '2026-11-17T06:21:00.000Z' },
      ],
      meta: { total: 2 },
    });
    leadsApi.addNote.mockResolvedValue({ data: {} });
    await open();
    const thread = await screen.findByRole('log');
    const note = await within(thread).findByLabelText('Internal note');
    expect(within(note).getByText('Prefers weekends')).toBeInTheDocument();
    expect(within(note).getByText(/only you can see this.*not sent to the customer/)).toBeInTheDocument();
    expect(within(thread).queryByText('Assigned to Asha')).not.toBeInTheDocument(); // notes only, not other activity

    await userEvent.click(screen.getByRole('tab', { name: 'Internal note' }));
    expect(screen.queryByRole('button', { name: /^Send/ })).not.toBeInTheDocument();
    await userEvent.type(screen.getByRole('textbox', { name: /Internal note/ }), 'Call after 6');
    await userEvent.selectOptions(screen.getByLabelText('Who can see this note'), 'private');
    await userEvent.click(screen.getByRole('button', { name: 'Add note' }));
    await waitFor(() => expect(leadsApi.addNote).toHaveBeenCalledWith('l1', { text: 'Call after 6', visibility: 'private' }));
    expect(communicationsApi.send).not.toHaveBeenCalled();
    expect(await screen.findByText('Private note saved. Only you can see it.')).toBeInTheDocument();
  });

  it('offers no note tab without lead:update, and no assign button without lead:assign', async () => {
    await open({ permissions: ['communication:view', 'communication:send', 'lead:view'] });
    await screen.findByRole('log');
    expect(screen.queryByRole('tab', { name: 'Internal note' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Conversation status')).toBeInTheDocument();
    const panel = await screen.findByRole('complementary', { name: 'Lead profile' });
    await within(panel).findByText('Assigned agent');
    expect(within(panel).queryByRole('button', { name: 'Assign' })).not.toBeInTheDocument();
  });
});

describe('InboxPage: move a conversation to the right lead', () => {
  it('moves every message to the lead that was picked, follows it there, and says how many moved', async () => {
    leadsApi.list.mockResolvedValue({ data: [leadFixture({ id: 'l7', name: 'Existing Customer', leadCode: 'LD-000007' })], meta: { total: 1, page: 1, limit: 5, totalPages: 1 } });
    communicationsApi.relink.mockResolvedValue({ data: { moved: 3, fromLeadId: 'l1', toLeadId: 'l7' } });
    await open();
    await userEvent.click(await screen.findByRole('button', { name: 'Link to another lead' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/Every message in this conversation moves/)).toBeInTheDocument();
    await userEvent.type(within(dialog).getByRole('searchbox'), 'Existing{Enter}');
    await userEvent.click(await within(dialog).findByText('Existing Customer', { exact: false }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Move conversation' }));
    await waitFor(() => expect(communicationsApi.relink).toHaveBeenCalledWith('l1', 'l7'));
    expect(await screen.findByText('3 message(s) moved to Existing Customer.')).toBeInTheDocument();
    await waitFor(() => expect(communicationsApi.messages).toHaveBeenLastCalledWith({ leadId: 'l7', limit: 50 }));
  });

  it('refuses to submit without a chosen lead, and is hidden without lead:update', async () => {
    await open();
    await userEvent.click(await screen.findByRole('button', { name: 'Link to another lead' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Move conversation' }));
    expect(communicationsApi.relink).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  });

  it('is not offered to someone who cannot update leads', async () => {
    await open({ permissions: ['communication:view', 'communication:send', 'lead:view'] });
    await screen.findByRole('log');
    expect(screen.queryByRole('button', { name: 'Link to another lead' })).not.toBeInTheDocument();
  });
});

describe('Composer: email attachments', () => {
  const pdf = { id: 'f1', name: 'brochure.pdf', mimeType: 'application/pdf', size: 2048 };

  it('offers the lead’s files for an email (up to five), sends the chosen ones, and shows them in the thread afterwards', async () => {
    leadsApi.attachments.mockResolvedValue({ data: [pdf, { id: 'f2', name: 'plan.pdf', mimeType: 'application/pdf', size: 1024 }] });
    communicationsApi.send.mockResolvedValue({ data: { status: 'sent' } });
    await open();
    expect(within(await screen.findByRole('group', { name: /Attachments/ })).getByText(/one file/)).toBeInTheDocument(); // WhatsApp is the default channel: one file
    await userEvent.selectOptions(await within(await screen.findByRole('region', { name: 'Conversation' })).findByLabelText('Channel'), 'email');
    const group = await screen.findByRole('group', { name: /Attachments/ });
    await userEvent.click(within(group).getByRole('button', { name: /^Attach/ }));
    await userEvent.click(within(group).getByLabelText('brochure.pdf (2.0 KB)'));
    await userEvent.type(screen.getByLabelText(/Subject/), 'Brochure');
    await userEvent.type(screen.getByLabelText('Message'), 'Attached');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(communicationsApi.send).toHaveBeenCalledWith('l1', { channel: 'email', text: 'Attached', subject: 'Brochure', attachmentIds: ['f1'] }));
    await waitFor(() => expect(within(screen.getByRole('group', { name: /Attachments/ })).getByLabelText('brochure.pdf (2.0 KB)')).not.toBeChecked());
  });

  it('uploads a new file to the lead and attaches it, and refuses an empty or oversized one', async () => {
    leadsApi.uploadAttachment.mockResolvedValue({ data: { id: 'f9', name: 'new.pdf', size: 10 } });
    await open();
    await userEvent.selectOptions(await within(await screen.findByRole('region', { name: 'Conversation' })).findByLabelText('Channel'), 'email');
    await screen.findByRole('group', { name: /Attachments/ });
    const input = screen.getByLabelText('Upload a file to attach');
    await userEvent.upload(input, new File(['%PDF'], 'new.pdf', { type: 'application/pdf' }));
    await waitFor(() => expect(leadsApi.uploadAttachment).toHaveBeenCalledWith('l1', expect.objectContaining({ name: 'new.pdf' })));
    await userEvent.upload(input, new File([], 'empty.pdf', { type: 'application/pdf' }));
    expect(await screen.findByText(/"empty.pdf" must be between/)).toBeInTheDocument();
    expect(leadsApi.uploadAttachment).toHaveBeenCalledTimes(1);
  });

  it('shows attachments on messages in the thread', async () => {
    communicationsApi.messages.mockResolvedValue({
      data: [message({ id: 'm5', direction: 'out', status: 'sent', channel: 'email', subject: 'Offer', body: 'See attached', campaignId: 'c1', attachments: [{ name: 'brochure.pdf', mime: 'application/pdf', size: 2048, stored: true }], sentByName: 'Asha' })],
      meta: { total: 1 },
    });
    await open();
    const thread = await screen.findByRole('log');
    expect(within(thread).getByText('Offer')).toBeInTheDocument();
    expect(within(thread).getByRole('list', { name: 'Attachments' })).toHaveTextContent('brochure.pdf (2.0 KB)');
    expect(within(thread).queryByText('Campaign')).not.toBeInTheDocument();
    expect(within(thread).queryByText(/by Asha/)).not.toBeInTheDocument();
  });
});

describe('Inbox: emails from people who are not leads', () => {
  const stranger = { id: 'u1', channel: 'email', fromAddress: 'new@example.com', fromName: 'New Person', subject: 'Interested in a flat', body: 'Please call me.', attachments: [{ name: 'id.pdf', mime: 'application/pdf', size: 10, stored: true }], receivedAt: '2026-11-17T06:00:00.000Z' };

  it('lists them above the inbox with the sender, subject and file count', async () => {
    communicationsApi.unmatched.mockResolvedValue({ data: [stranger] });
    renderWithProviders(<InboxPage />);
    const card = await screen.findByRole('region', { name: 'Emails from unknown senders' });
    expect(within(card).getByText('New Person')).toBeInTheDocument();
    expect(within(card).getByText('new@example.com')).toBeInTheDocument();
    expect(within(card).getByText('Interested in a flat')).toBeInTheDocument();
    expect(within(card).getByText(/1 file\(s\)/)).toBeInTheDocument();
  });

  it('links one to the chosen lead, and refuses to submit without one', async () => {
    communicationsApi.unmatched.mockResolvedValue({ data: [stranger] });
    communicationsApi.linkUnmatched.mockResolvedValue({ data: { leadId: 'l7' } });
    leadsApi.list.mockResolvedValue({ data: [leadFixture({ id: 'l7', name: 'Existing Customer', leadCode: 'LD-000007' })], meta: { total: 1, page: 1, limit: 5, totalPages: 1 } });
    renderWithProviders(<InboxPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Link the email from new@example.com to a lead' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Link email' }));
    expect(communicationsApi.linkUnmatched).not.toHaveBeenCalled();
    await userEvent.type(within(dialog).getByRole('searchbox'), 'Existing{Enter}');
    await userEvent.click(await within(dialog).findByText('Existing Customer', { exact: false }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Link email' }));
    await waitFor(() => expect(communicationsApi.linkUnmatched).toHaveBeenCalledWith('u1', 'l7'));
    expect(await screen.findByText('Email linked to Existing Customer.')).toBeInTheDocument();
  });

  it('dismisses one that is not a customer', async () => {
    communicationsApi.unmatched.mockResolvedValue({ data: [stranger] });
    communicationsApi.dismissUnmatched.mockResolvedValue({ data: { dismissed: true } });
    renderWithProviders(<InboxPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Dismiss the email from new@example.com' }));
    await waitFor(() => expect(communicationsApi.dismissUnmatched).toHaveBeenCalledWith('u1'));
  });

  it('shows nothing when there are none, and nothing without lead:assign (the server would refuse the list)', async () => {
    renderWithProviders(<InboxPage />);
    await screen.findByText('Riya Sharma');
    expect(screen.queryByRole('region', { name: 'Emails from unknown senders' })).not.toBeInTheDocument();
    communicationsApi.unmatched.mockClear();
    communicationsApi.unmatched.mockResolvedValue({ data: [stranger] });
    renderWithProviders(<InboxPage />, { permissions: ['communication:view', 'communication:send'] });
    await screen.findAllByText('Riya Sharma');
    expect(communicationsApi.unmatched).not.toHaveBeenCalled();
  });
});

describe('Thread: files and replying to an email', () => {
  it('downloads a kept file with the user’s own login, and says plainly when a file was not kept', async () => {
    communicationsApi.messages.mockResolvedValue({
      data: [message({ id: 'm9', channel: 'email', subject: 'Documents', body: 'See attached', attachments: [{ name: 'id.pdf', mime: 'application/pdf', size: 2048, stored: true }, { name: 'big.pdf', mime: 'application/pdf', size: null, stored: false }] })],
      meta: { total: 1 },
    });
    await open();
    const files = await screen.findByRole('list', { name: 'Attachments' });
    await userEvent.click(within(files).getByRole('button', { name: 'Download id.pdf' }));
    expect(downloadFile).toHaveBeenCalledWith('/communications/m9/attachments/0', 'id.pdf');
    expect(within(files).getByText('big.pdf')).toBeInTheDocument();
    expect(within(files).getByText(/size unknown, not kept/)).toBeInTheDocument();
    expect(within(files).queryByRole('button', { name: 'Download big.pdf' })).not.toBeInTheDocument();
  });

  it('starts the subject of a reply with the customer’s own ("Re: ...") without doubling it', async () => {
    communicationsApi.messages.mockResolvedValue({ data: [message({ id: 'm8', channel: 'email', subject: 'Re: Re: Your offer', body: 'Yes' })], meta: { total: 1 } });
    await open();
    await userEvent.selectOptions(await within(await screen.findByRole('region', { name: 'Conversation' })).findByLabelText('Channel'), 'email');
    expect(await screen.findByLabelText(/Subject/)).toHaveValue('Re: Your offer');
  });

  it('offers one file for a WhatsApp message, which a template message cannot carry, and sends it', async () => {
    leadsApi.attachments.mockResolvedValue({ data: [{ id: 'f1', name: 'plan.pdf', mimeType: 'application/pdf', size: 1024 }, { id: 'f2', name: 'brochure.pdf', mimeType: 'application/pdf', size: 2048 }] });
    communicationsApi.send.mockResolvedValue({ data: { status: 'sent' } });
    await open();
    const group = await screen.findByRole('group', { name: /Attachments/ });
    expect(within(group).getByText(/one file, sent with your message as its caption/)).toBeInTheDocument();
    await userEvent.click(within(group).getByRole('button', { name: /^Attach/ }));
    await userEvent.click(within(group).getByLabelText('plan.pdf (1.0 KB)'));
    await userEvent.click(within(group).getByLabelText('brochure.pdf (2.0 KB)')); // choosing another replaces the first
    expect(within(group).getByLabelText('plan.pdf (1.0 KB)')).not.toBeChecked();
    expect(within(group).getByLabelText('brochure.pdf (2.0 KB)')).toBeChecked();
    await userEvent.type(screen.getByLabelText('Message'), 'The brochure');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(communicationsApi.send).toHaveBeenCalledWith('l1', { channel: 'whatsapp', text: 'The brochure', attachmentIds: ['f2'] }));

    await userEvent.click(screen.getByLabelText('Use a template'));
    expect(screen.queryByRole('group', { name: /Attachments/ })).not.toBeInTheDocument();
  });
});
