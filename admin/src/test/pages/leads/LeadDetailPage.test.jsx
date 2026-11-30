import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api/http';
import { lead, lookups, meta } from '@/test/fixtures';
import { renderWithProviders } from '@/test/render';
import { LeadDetailPage } from '@/pages/leads/LeadDetailPage';

vi.mock('@/features/leads/api/leads.api', () => ({
  leadsApi: {
    get: vi.fn(),
    update: vi.fn(),
    changeStage: vi.fn(),
    archive: vi.fn(),
    restore: vi.fn(),
    activities: vi.fn(),
    duplicates: vi.fn(),
    assignments: vi.fn(),
    tags: vi.fn(),
    userOptions: vi.fn(),
    addNote: vi.fn(),
    deleteNote: vi.fn(),
    merge: vi.fn(),
    dismissDuplicate: vi.fn(),
    assign: vi.fn(),
  },
}));
vi.mock('@/features/settings/api/settings.api', () => ({ settingsApi: { lookups: vi.fn() } }));
// The Messages card is not under test here; keep it from calling the real API.
vi.mock('@/features/communications/api/communications.api', () => ({
  communicationsApi: { messages: vi.fn().mockResolvedValue({ data: [], meta: { total: 0 } }), markRead: vi.fn().mockResolvedValue({ data: { marked: 0 } }), templates: vi.fn().mockResolvedValue({ data: [] }), send: vi.fn() },
}));
const { leadsApi } = await import('@/features/leads/api/leads.api');
const { settingsApi } = await import('@/features/settings/api/settings.api');

const renderPage = (options) =>
  renderWithProviders(
    <Routes>
      <Route path="/leads/:leadId" element={<LeadDetailPage />} />
    </Routes>,
    { route: '/leads/l1', ...options },
  );

beforeEach(() => {
  vi.clearAllMocks();
  leadsApi.duplicates.mockResolvedValue({ data: [] });
  leadsApi.assignments.mockResolvedValue({ data: [] });
  leadsApi.tags.mockResolvedValue({ data: [] });
  leadsApi.userOptions.mockResolvedValue({ data: [] });
  settingsApi.lookups.mockResolvedValue({ data: lookups });
  leadsApi.activities.mockResolvedValue({
    data: [{ id: 'a1', type: 'created', summary: 'Lead created from Website', actorName: 'Admin', occurredAt: '2026-11-17T05:00:00.000Z' }],
    meta: meta(1),
  });
});

describe('LeadDetailPage', () => {
  it('shows contact, requirement, details and the timeline', async () => {
    leadsApi.get.mockResolvedValue({ data: lead({ ownerName: 'Meera', tags: ['vip'] }) });
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Anita Rao' })).toBeInTheDocument();
    expect(screen.getByText('+919811100001')).toBeInTheDocument();
    expect(screen.getByText('Gurugram')).toBeInTheDocument();
    expect(screen.getByText(/₹ 50 K – ₹ 90 K/)).toBeInTheDocument();
    expect(screen.getByText('Meera')).toBeInTheDocument();
    expect(screen.getByText('vip')).toBeInTheDocument();
    expect(await screen.findByText('Source')).toBeInTheDocument();
    expect(screen.getAllByText('Website').length).toBeGreaterThan(0);
  });

  it('shows a not-found state for a 404', async () => {
    leadsApi.get.mockRejectedValue(new ApiError('Lead not found', { status: 404 }));
    renderPage();
    expect(await screen.findByText('Lead not available')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /back to leads/i })).not.toBeInTheDocument(); // the layout's Back button is the only one
  });

  it('never offers Won as a stage and requires a lost reason for Lost', async () => {
    leadsApi.get.mockResolvedValue({ data: lead() });
    leadsApi.changeStage.mockResolvedValue({ data: lead({ stageKey: 'lost', stageCategory: 'lost' }) });
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: /change stage/i }));
    const dialog = await screen.findByRole('dialog');

    const options = within(dialog).getAllByRole('option').map((o) => o.textContent);
    expect(options).toEqual(['Contacted', 'Lost']);
    expect(options.join()).not.toMatch(/won/i);

    await userEvent.selectOptions(within(dialog).getByLabelText(/new stage/i), 'lost');
    await userEvent.click(within(dialog).getByRole('button', { name: /move lead/i }));
    expect(await within(dialog).findByText('Choose a reason')).toBeInTheDocument();
    expect(leadsApi.changeStage).not.toHaveBeenCalled();

    await userEvent.selectOptions(within(dialog).getByLabelText(/lost reason/i), 'price_too_high');
    await userEvent.click(within(dialog).getByRole('button', { name: /move lead/i }));
    await waitFor(() =>
      expect(leadsApi.changeStage).toHaveBeenCalledWith('l1', { stageKey: 'lost', lostReasonKey: 'price_too_high' }),
    );
    expect(await screen.findByText('Stage updated.')).toBeInTheDocument();
  });

  it('shows a server error from a rejected stage change', async () => {
    leadsApi.get.mockResolvedValue({ data: lead() });
    leadsApi.changeStage.mockRejectedValue(new ApiError('Stage "Contacted" needs: email', { status: 422 }));
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: /change stage/i }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: /move lead/i }));
    expect(await within(dialog).findByText(/needs: email/)).toBeInTheDocument();
  });

  it('archives with a confirmation, and archived leads cannot be edited', async () => {
    leadsApi.get.mockResolvedValue({ data: lead() });
    leadsApi.archive.mockResolvedValue({ data: lead({ archivedAt: '2026-11-17T06:00:00.000Z' }) });
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: /^archive$/i }));
    const dialog = await screen.findByRole('dialog');
    leadsApi.get.mockResolvedValue({ data: lead({ archivedAt: '2026-11-17T06:00:00.000Z' }) });
    await userEvent.click(within(dialog).getByRole('button', { name: /^archive$/i }));
    await waitFor(() => expect(leadsApi.archive).toHaveBeenCalledTimes(1));
    expect(leadsApi.archive.mock.calls[0][0]).toBe('l1');
    expect(await screen.findByRole('button', { name: /^restore$/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^edit$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /change stage/i })).not.toBeInTheDocument();
  });

  it('hides edit actions without lead:update', async () => {
    leadsApi.get.mockResolvedValue({ data: lead() });
    renderPage({ permissions: ['lead:view'] });
    await screen.findByRole('heading', { name: 'Anita Rao' });
    expect(screen.queryByRole('button', { name: /^edit$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^archive$/i })).not.toBeInTheDocument();
  });

  it('edits a lead and sends null for cleared optional fields', async () => {
    leadsApi.get.mockResolvedValue({ data: lead() });
    leadsApi.update.mockResolvedValue({ data: lead({ name: 'Anita Rao-Shah' }), warnings: [] });
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: /^edit$/i }));
    const name = await screen.findByLabelText(/customer name/i);
    await userEvent.clear(name);
    await userEvent.type(name, 'Anita Rao-Shah');
    await userEvent.clear(screen.getByLabelText(/^email/i));
    await userEvent.click(screen.getByRole('button', { name: /save changes/i }));

    await waitFor(() => expect(leadsApi.update).toHaveBeenCalledTimes(1));
    const [id, body] = leadsApi.update.mock.calls[0];
    expect(id).toBe('l1');
    expect(body).toMatchObject({ name: 'Anita Rao-Shah', email: null });
    expect(await screen.findByText('Lead updated.')).toBeInTheDocument();
  });
});
