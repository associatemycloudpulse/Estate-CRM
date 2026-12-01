import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api/http';
import { lookups } from '@/test/fixtures';
import { renderWithProviders } from '@/test/render';
import { ChangeStageModal } from '@/features/leads/components/ChangeStageModal';
import { StageHistory } from '@/features/leads/components/StageHistory';

vi.mock('@/features/leads/api/leads.api', () => ({ leadsApi: { stageHistory: vi.fn() } }));
vi.mock('@/features/settings/api/settings.api', () => ({ settingsApi: { lookups: vi.fn() } }));
const { leadsApi } = await import('@/features/leads/api/leads.api');
const { settingsApi } = await import('@/features/settings/api/settings.api');

const data = {
  current: { stageKey: 'lost', stageName: 'Lost', stageCategory: 'lost', enteredAt: '2026-11-17T08:00:00.000Z' },
  history: [
    { id: 'h3', fromStageKey: 'contacted', fromStageName: 'Contacted', toStageKey: 'lost', toStageName: 'Lost', toCategory: 'lost', lostReasonKey: 'price_too_high', note: 'Wanted 20% off', via: 'manual', durationMs: 90_000_000, actorName: 'Meera', at: '2026-11-17T08:00:00.000Z' },
    { id: 'h2', fromStageKey: 'new', fromStageName: 'New', toStageKey: 'contacted', toStageName: 'Contacted', toCategory: 'open', via: 'bulk', durationMs: 120_000, actorName: 'Asha', at: '2026-11-16T08:00:00.000Z' },
    { id: 'h1', fromStageKey: null, fromStageName: null, toStageKey: 'new', toStageName: 'New', toCategory: 'open', via: 'created', durationMs: null, actorName: 'Asha', at: '2026-11-15T08:00:00.000Z' },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  settingsApi.lookups.mockResolvedValue({ data: lookups });
  leadsApi.stageHistory.mockResolvedValue({ data });
});

describe('StageHistory', () => {
  it('lists every move newest first with who, when, how it happened and how long the lead stayed', async () => {
    renderWithProviders(<StageHistory leadId="l1" />);
    const list = await screen.findByRole('list', { name: 'Stage history' });
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent('Contacted');
    expect(items[0]).toHaveTextContent('Lost');
    expect(items[0]).toHaveTextContent('Meera');
    expect(items[0]).toHaveTextContent('Moved by hand');
    expect(items[0]).toHaveTextContent('After 1d 1h in Contacted');
    expect(items[0]).toHaveTextContent('Reason: Price too high'); // the label, not the key
    expect(items[0]).toHaveTextContent('Wanted 20% off');
    expect(items[1]).toHaveTextContent('Bulk move');
    expect(items[1]).toHaveTextContent('After 2m in New');
    expect(items[2]).toHaveTextContent('Entered the pipeline in');
    expect(items[2]).toHaveTextContent('Lead created');
    expect(screen.getByText(/now in/i).parentElement).toHaveTextContent('Now in Lost');
    expect(leadsApi.stageHistory).toHaveBeenCalledWith('l1');
  });

  it('marks moves rebuilt from the old timeline', async () => {
    leadsApi.stageHistory.mockResolvedValue({ data: { ...data, history: [{ ...data.history[1], legacy: true, durationMs: null }] } });
    renderWithProviders(<StageHistory leadId="l1" />);
    expect(await screen.findByText('Earlier history')).toBeInTheDocument();
  });

  it('shows an empty note and an error state', async () => {
    leadsApi.stageHistory.mockResolvedValueOnce({ data: { ...data, history: [] } });
    const first = renderWithProviders(<StageHistory leadId="l1" />);
    expect(await screen.findByText('No stage changes yet')).toBeInTheDocument();
    first.unmount();

    leadsApi.stageHistory.mockRejectedValueOnce(new ApiError('boom', { status: 500 }));
    renderWithProviders(<StageHistory leadId="l1" />);
    expect(await screen.findByText(/something went wrong/i)).toBeInTheDocument();
  });
});

describe('ChangeStageModal rules', () => {
  const stages = [
    { key: 'new', name: 'New', category: 'open', allowedNext: ['contacted', 'lost'] },
    { key: 'contacted', name: 'Contacted', category: 'open', allowedNext: [] },
    { key: 'qualified', name: 'Qualified', category: 'open', allowedNext: [] },
    { key: 'won', name: 'Won', category: 'won', allowedNext: [] },
    { key: 'lost', name: 'Lost', category: 'lost', allowedNext: [] },
    { key: 'cancelled', name: 'Cancelled', category: 'cancelled', allowedNext: [] },
  ];

  it('lists only the stages the current stage allows, never Won or Cancelled', async () => {
    renderWithProviders(
      <ChangeStageModal lead={{ id: 'l1', name: 'Anita', stageKey: 'new' }} lookups={{ ...lookups, stages }} onClose={() => {}} onSubmit={() => {}} />,
    );
    const select = await screen.findByLabelText(/new stage/i);
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['Contacted', 'Lost']);
    await userEvent.selectOptions(select, 'lost');
    expect(screen.getByLabelText(/lost reason/i)).toBeInTheDocument();
  });

  it('offers every open stage when the current one has no rule', async () => {
    renderWithProviders(
      <ChangeStageModal lead={{ id: 'l1', name: 'Anita', stageKey: 'contacted' }} lookups={{ ...lookups, stages }} onClose={() => {}} onSubmit={() => {}} />,
    );
    const select = await screen.findByLabelText(/new stage/i);
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['New', 'Qualified', 'Lost']);
  });
});
