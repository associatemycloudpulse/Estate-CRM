import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api/http';
import { lead, lookups } from '@/test/fixtures';
import { renderWithProviders } from '@/test/render';
import { LeadPipelinePage } from '@/pages/leads/LeadPipelinePage';

vi.mock('@/features/leads/api/leads.api', () => ({
  leadsApi: { pipeline: vi.fn(), changeStage: vi.fn(), userOptions: vi.fn() },
}));
vi.mock('@/features/settings/api/settings.api', () => ({ settingsApi: { lookups: vi.fn(), get: vi.fn(), updateStages: vi.fn() } }));
const { leadsApi } = await import('@/features/leads/api/leads.api');
const { settingsApi } = await import('@/features/settings/api/settings.api');

const col = (stage, leads, total = leads.length) => ({
  stage: { ...stage, active: true },
  total,
  leads,
});
const board = (over = {}) => ({
  data: {
    perColumn: 20,
    columns: [
      col(lookups.stages[0], [lead(), lead({ id: 'l2', leadCode: 'LD-000002', name: 'Bharat Singh', priority: 'cold', ownerName: 'Meera' })]),
      col(lookups.stages[1], []),
      col(lookups.stages[2], []),
      col(lookups.stages[3], []),
    ],
    ...over,
  },
});

const column = (name) => screen.getByRole('listitem', { name: new RegExp(`^${name},`) });
const dataTransfer = { setData: vi.fn(), getData: vi.fn(), effectAllowed: '' };

beforeEach(() => {
  vi.clearAllMocks();
  settingsApi.lookups.mockResolvedValue({ data: lookups });
  leadsApi.userOptions.mockResolvedValue({ data: [{ id: 'u1', name: 'Meera' }] });
  leadsApi.pipeline.mockResolvedValue(board());
});

describe('LeadPipelinePage (Part 6)', () => {
  it('shows loading, then one column per stage with totals and lead cards', async () => {
    renderWithProviders(<LeadPipelinePage />);
    expect(screen.getByRole('status', { name: /loading pipeline/i })).toBeInTheDocument();
    expect(await screen.findByText('Anita Rao')).toBeInTheDocument();
    expect(column('New')).toHaveAccessibleName('New, 2 leads');
    expect(within(column('New')).getByText('Bharat Singh')).toBeInTheDocument();
    expect(within(column('Won')).getByText(/set automatically when a booking is confirmed/i)).toBeInTheDocument();
    expect(within(column('New')).getByRole('heading', { name: 'New' })).toBeInTheDocument();
    expect(within(column('New')).getByRole('link', { name: /open new list/i })).toHaveAttribute('href', '/leads?stageKey=new');
    expect(leadsApi.pipeline).toHaveBeenCalledWith(expect.objectContaining({ perColumn: 20 }));
  });

  it('shows empty, filtered-empty, forbidden and error states', async () => {
    leadsApi.pipeline.mockResolvedValueOnce(board({ columns: lookups.stages.map((s) => col(s, [])) }));
    const first = renderWithProviders(<LeadPipelinePage />);
    expect(await screen.findByText('No leads in the pipeline yet')).toBeInTheDocument();
    first.unmount();

    leadsApi.pipeline.mockRejectedValueOnce(new ApiError('no', { status: 403 }));
    const second = renderWithProviders(<LeadPipelinePage />);
    expect(await screen.findByText(/do not have access/i)).toBeInTheDocument();
    second.unmount();

    leadsApi.pipeline.mockRejectedValueOnce(new ApiError('boom', { status: 500 }));
    renderWithProviders(<LeadPipelinePage />);
    expect(await screen.findByText(/something went wrong/i)).toBeInTheDocument();
  });

  it('sends filters to the server and can clear them', async () => {
    renderWithProviders(<LeadPipelinePage />);
    await screen.findByText('Anita Rao');
    await userEvent.selectOptions(screen.getByLabelText('Filter by priority'), 'hot');
    await waitFor(() => expect(leadsApi.pipeline).toHaveBeenLastCalledWith(expect.objectContaining({ priority: 'hot' })));

    leadsApi.pipeline.mockResolvedValue(board({ columns: lookups.stages.map((s) => col(s, [])) }));
    await userEvent.selectOptions(screen.getByLabelText('Filter by owner'), 'u1');
    expect(await screen.findByText('No leads match your filters')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /clear filters/i }));
    await waitFor(() => expect(leadsApi.pipeline).toHaveBeenLastCalledWith(expect.objectContaining({ priority: '', ownerId: '' })));
  });

  it('links to the full list when a column holds more than it shows', async () => {
    leadsApi.pipeline.mockResolvedValue(board({ columns: [col(lookups.stages[0], [lead()], 37), ...lookups.stages.slice(1).map((s) => col(s, []))] }));
    renderWithProviders(<LeadPipelinePage />);
    const link = await screen.findByRole('link', { name: /view all 37 in list/i });
    expect(link).toHaveAttribute('href', '/leads?stageKey=new');
  });

  it('moves a lead with the keyboard-friendly Move menu', async () => {
    leadsApi.changeStage.mockResolvedValue({ data: lead() });
    renderWithProviders(<LeadPipelinePage />);
    await screen.findByText('Anita Rao');
    const select = screen.getByLabelText('Move Anita Rao to stage');
    const options = within(select).getAllByRole('option').map((o) => o.textContent);
    expect(options).toEqual(['Move to', 'Contacted', 'Lost']); // never the current stage, never Won
    await userEvent.selectOptions(select, 'contacted');
    await waitFor(() => expect(leadsApi.changeStage).toHaveBeenCalledTimes(1));
    expect(leadsApi.changeStage.mock.calls[0].slice(0, 2)).toEqual(['l1', { stageKey: 'contacted' }]);
    expect(await screen.findByText('Moved Anita Rao to Contacted.')).toBeInTheDocument();
  });

  it('shows the card in its new column at once, before the server has answered', async () => {
    leadsApi.changeStage.mockReturnValue(new Promise(() => {})); // never answers
    renderWithProviders(<LeadPipelinePage />);
    await screen.findByText('Anita Rao');
    expect(within(column('New')).getByText('Anita Rao')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Move Anita Rao to stage'), 'contacted');
    await waitFor(() => expect(within(column('Contacted')).getByText('Anita Rao')).toBeInTheDocument());
    expect(within(column('New')).queryByText('Anita Rao')).not.toBeInTheDocument();
  });

  it('puts the card back when the server refuses the move', async () => {
    leadsApi.changeStage.mockRejectedValue(new ApiError('Add an email first', { status: 422 }));
    renderWithProviders(<LeadPipelinePage />);
    await screen.findByText('Anita Rao');
    await userEvent.selectOptions(screen.getByLabelText('Move Anita Rao to stage'), 'contacted');
    expect(await screen.findByText('Add an email first')).toBeInTheDocument();
    await waitFor(() => expect(within(column('New')).getByText('Anita Rao')).toBeInTheDocument());
    expect(within(column('Contacted')).queryByText('Anita Rao')).not.toBeInTheDocument();
  });

  it('moves a lead by dragging it to another column', async () => {
    leadsApi.changeStage.mockResolvedValue({ data: lead() });
    renderWithProviders(<LeadPipelinePage />);
    const card = (await screen.findByText('Anita Rao')).closest('li');
    expect(card).toHaveAttribute('draggable', 'true');
    fireEvent.dragStart(card, { dataTransfer });
    fireEvent.dragOver(column('Contacted'), { dataTransfer });
    fireEvent.drop(column('Contacted'), { dataTransfer });
    await waitFor(() => expect(leadsApi.changeStage).toHaveBeenCalledTimes(1));
    expect(leadsApi.changeStage.mock.calls[0][1]).toEqual({ stageKey: 'contacted' });
  });

  it('does not accept drops on the Won column', async () => {
    renderWithProviders(<LeadPipelinePage />);
    const card = (await screen.findByText('Anita Rao')).closest('li');
    fireEvent.dragStart(card, { dataTransfer });
    fireEvent.dragOver(column('Won'), { dataTransfer });
    fireEvent.drop(column('Won'), { dataTransfer });
    expect(leadsApi.changeStage).not.toHaveBeenCalled();
  });

  it('asks for a lost reason when a lead is dropped on Lost', async () => {
    leadsApi.changeStage.mockResolvedValue({ data: lead() });
    renderWithProviders(<LeadPipelinePage />);
    await userEvent.selectOptions(await screen.findByLabelText('Move Anita Rao to stage'), 'lost');
    const dialog = await screen.findByRole('dialog');
    expect(leadsApi.changeStage).not.toHaveBeenCalled();
    expect(within(dialog).getByLabelText(/new stage/i)).toHaveValue('lost');
    await userEvent.click(within(dialog).getByRole('button', { name: /move lead/i }));
    expect(await within(dialog).findByText('Choose a reason')).toBeInTheDocument();

    await userEvent.selectOptions(within(dialog).getByLabelText(/lost reason/i), 'not_interested');
    await userEvent.click(within(dialog).getByRole('button', { name: /move lead/i }));
    await waitFor(() => expect(leadsApi.changeStage).toHaveBeenCalledTimes(1));
    expect(leadsApi.changeStage.mock.calls[0][1]).toEqual({ stageKey: 'lost', lostReasonKey: 'not_interested' });
    expect(await screen.findByText('Moved Anita Rao to Lost.')).toBeInTheDocument();
  });

  it('keeps Won leads fixed and shows a server rejection', async () => {
    leadsApi.pipeline.mockResolvedValue(
      board({
        columns: [
          col(lookups.stages[0], [lead()]),
          col(lookups.stages[1], []),
          col(lookups.stages[2], [lead({ id: 'w1', name: 'Won Lead', stageKey: 'won', stageCategory: 'won' })]),
          col(lookups.stages[3], []),
        ],
      }),
    );
    leadsApi.changeStage.mockRejectedValue(new ApiError('Stage "Contacted" needs: email', { status: 422 }));
    renderWithProviders(<LeadPipelinePage />);
    const won = (await screen.findByText('Won Lead')).closest('li');
    expect(won).toHaveAttribute('draggable', 'false');
    expect(screen.queryByLabelText('Move Won Lead to stage')).not.toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText('Move Anita Rao to stage'), 'contacted');
    expect(await screen.findByText(/needs: email/)).toBeInTheDocument();
  });

  it('is view-only without lead:update', async () => {
    renderWithProviders(<LeadPipelinePage />, { permissions: ['lead:view'] });
    const card = (await screen.findByText('Anita Rao')).closest('li');
    expect(card).toHaveAttribute('draggable', 'false');
    expect(screen.queryByLabelText('Move Anita Rao to stage')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Filter by owner')).not.toBeInTheDocument();
  });

  it('shows each stage as a full-width section of rows, with an empty note for stages without leads', async () => {
    renderWithProviders(<LeadPipelinePage />);
    await screen.findByText('Anita Rao');
    const rows = within(column('New')).getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(within(rows[1]).getByText('Meera')).toBeInTheDocument(); // owner column
    expect(within(rows[0]).getByText('Unassigned')).toBeInTheDocument();
    expect(within(column('Contacted')).getByText('No leads in this stage.')).toBeInTheDocument();
  });

  it('shows only the selected stage when a stage chip is clicked', async () => {
    renderWithProviders(<LeadPipelinePage />);
    await screen.findByText('Anita Rao');
    expect(column('Contacted')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /^new/i }));
    expect(column('New')).toBeInTheDocument();
    expect(screen.queryByRole('listitem', { name: /^contacted,/i })).not.toBeInTheDocument();
    expect(screen.getByText('Anita Rao')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /^all/i }));
    expect(column('Contacted')).toBeInTheDocument();
  });

  it('tells the user where to drop while a row is being dragged', async () => {
    renderWithProviders(<LeadPipelinePage />);
    const row = (await screen.findByText('Anita Rao')).closest('li');
    fireEvent.dragStart(row, { dataTransfer });
    expect(await within(column('Contacted')).findByText('Drop here to move the lead to this stage.')).toBeInTheDocument();
    expect(within(column('Won')).queryByText(/drop here/i)).not.toBeInTheDocument(); // Won is never a target
  });
});

describe('LeadPipelinePage (Part 10)', () => {
  const withLookups = (over) => settingsApi.lookups.mockResolvedValue({ data: { ...lookups, ...over } });
  const stagesWith = (patch) => lookups.stages.map((s) => ({ ...s, ...(patch[s.key] ?? {}) }));
  const summary = { total: 2, openLeads: 2, pipelineValueMinor: 5_000_000, stalled: 1 };

  it('shows the pipeline value, stalled count and each stage\'s value', async () => {
    leadsApi.pipeline.mockResolvedValue(
      board({
        summary,
        columns: [
          { ...col(lookups.stages[0], [lead({ stalled: true, daysInStage: 9 }), lead({ id: 'l2', name: 'Bharat Singh', stalled: false, daysInStage: 1 })]), valueMinor: 5_000_000, stalledCount: 1 },
          ...lookups.stages.slice(1).map((s) => ({ ...col(s, []), valueMinor: 0, stalledCount: 0 })),
        ],
      }),
    );
    renderWithProviders(<LeadPipelinePage />);
    await screen.findByText('Anita Rao');
    const totals = screen.getByLabelText('Pipeline summary');
    expect(totals.textContent).toMatch(/2 open leads/);
    expect(totals.textContent).toMatch(/Pipeline value ₹ 50 K/);
    expect(totals.textContent).toMatch(/1 stalled/);
    expect(within(column('New')).getByText(/^Value ₹ 50 K/)).toBeInTheDocument();
    expect(within(column('New')).getByText('1 stalled')).toBeInTheDocument();
    expect(within(column('New')).getByText('Stalled · 9d')).toBeInTheDocument();
    expect(within(column('New')).getAllByText(/Stalled ·/)).toHaveLength(1); // only the stalled lead carries the flag
  });

  it('filters by team and by stalled leads on the server', async () => {
    withLookups({ teams: [{ id: 't1', name: 'Closers' }] });
    renderWithProviders(<LeadPipelinePage />);
    await screen.findByText('Anita Rao');
    await userEvent.selectOptions(screen.getByLabelText('Filter by team'), 't1');
    await waitFor(() => expect(leadsApi.pipeline).toHaveBeenLastCalledWith(expect.objectContaining({ teamId: 't1' })));
    await userEvent.click(screen.getByLabelText(/stalled only/i));
    await waitFor(() => expect(leadsApi.pipeline).toHaveBeenLastCalledWith(expect.objectContaining({ teamId: 't1', stalled: true })));
  });

  it('hides the team filter when the company has no teams', async () => {
    renderWithProviders(<LeadPipelinePage />);
    await screen.findByText('Anita Rao');
    expect(screen.queryByLabelText('Filter by team')).not.toBeInTheDocument();
  });

  it('offers only the stages a transition rule allows, in the menu and as drop targets', async () => {
    withLookups({ stages: stagesWith({ new: { allowedNext: ['lost'] } }) });
    leadsApi.changeStage.mockResolvedValue({ data: lead() });
    renderWithProviders(<LeadPipelinePage />);
    const select = await screen.findByLabelText('Move Anita Rao to stage');
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['Move to', 'Lost']);

    const card = screen.getByText('Anita Rao').closest('li');
    fireEvent.dragStart(card, { dataTransfer });
    expect(within(column('Contacted')).queryByText(/drop here/i)).not.toBeInTheDocument();
    fireEvent.dragOver(column('Contacted'), { dataTransfer });
    fireEvent.drop(column('Contacted'), { dataTransfer });
    expect(leadsApi.changeStage).not.toHaveBeenCalled();
  });

  it('never offers Cancelled: it follows the booking', async () => {
    const cancelled = { key: 'cancelled', name: 'Cancelled', category: 'cancelled', color: '#6b7280', order: 4 };
    withLookups({ stages: [...lookups.stages, cancelled] });
    leadsApi.pipeline.mockResolvedValue(board({ columns: [...board().data.columns, col({ ...cancelled }, [])] }));
    renderWithProviders(<LeadPipelinePage />);
    const select = await screen.findByLabelText('Move Anita Rao to stage');
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).not.toContain('Cancelled');
    expect(within(column('Cancelled')).getByText(/set automatically when a confirmed booking is cancelled/i)).toBeInTheDocument();
    fireEvent.dragStart(screen.getByText('Anita Rao').closest('li'), { dataTransfer });
    fireEvent.drop(column('Cancelled'), { dataTransfer });
    expect(leadsApi.changeStage).not.toHaveBeenCalled();
  });

  it('shows a renamed stage under its new name everywhere', async () => {
    const renamed = stagesWith({ contacted: { name: 'First Call Done' } });
    withLookups({ stages: renamed });
    leadsApi.pipeline.mockResolvedValue(board({ columns: renamed.map((s) => col(s, s.key === 'new' ? [lead()] : [])) }));
    renderWithProviders(<LeadPipelinePage />);
    await screen.findByText('Anita Rao');
    expect(column('First Call Done')).toBeInTheDocument();
    expect(within(screen.getByLabelText('Move Anita Rao to stage')).getByRole('option', { name: 'First Call Done' })).toBeInTheDocument();
  });
});

describe('LeadPipelinePage: board view', () => {
  beforeEach(() => window.localStorage.clear());

  it('opens as a board, switches to the list, and remembers the choice', async () => {
    const first = renderWithProviders(<LeadPipelinePage />);
    await screen.findByText('Anita Rao');
    expect(screen.getByRole('list', { name: 'Pipeline stages' })).toHaveClass('crm-board');
    await userEvent.click(screen.getByRole('button', { name: 'List' }));
    expect(screen.getByRole('list', { name: 'Pipeline stages' })).toHaveClass('crm-pipe');
    expect(screen.queryByRole('button', { name: /card details/i })).not.toBeInTheDocument();
    first.unmount();
    renderWithProviders(<LeadPipelinePage />);
    await screen.findByText('Anita Rao');
    expect(screen.getByRole('list', { name: 'Pipeline stages' })).toHaveClass('crm-pipe');
  });

  it('lets a person choose what the cards show, and keeps that choice', async () => {
    const first = renderWithProviders(<LeadPipelinePage />);
    const card = (await screen.findByText('Anita Rao')).closest('li');
    expect(within(card).getByText('Phone')).toBeInTheDocument();
    expect(within(card).getByText('LD-000001')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /card details/i }));
    await userEvent.click(screen.getByLabelText('Phone'));
    await userEvent.click(screen.getByLabelText('Lead code'));
    expect(within(card).queryByText('Phone')).not.toBeInTheDocument();
    expect(within(card).queryByText('LD-000001')).not.toBeInTheDocument();
    first.unmount();
    renderWithProviders(<LeadPipelinePage />);
    const again = (await screen.findByText('Anita Rao')).closest('li');
    expect(within(again).queryByText('Phone')).not.toBeInTheDocument();
    expect(within(again).queryByText('LD-000001')).not.toBeInTheDocument();
  });

  it('shows a spaced phone number, the enquiry form and readable tags on a card', async () => {
    const rich = lead({ phone: '+919000000101', sourceKey: 'meta_ads', sourceName: 'Meta Ads', sourceDetail: 'Sector 54 3BHK Form', tags: ['family-buyer'], nextFollowUpAt: null });
    leadsApi.pipeline.mockResolvedValue(board({ columns: lookups.stages.map((s) => col(s, s.key === 'new' ? [rich] : [])) }));
    renderWithProviders(<LeadPipelinePage />);
    const card = (await screen.findByText('Anita Rao')).closest('li');
    expect(within(card).getByText('+91 9000000101')).toBeInTheDocument();
    expect(within(card).getByText('Lead Source')).toBeInTheDocument();
    expect(within(card).getByText('Enquiry Form')).toBeInTheDocument();
    expect(within(card).getByText('Sector 54 · 3BHK')).toBeInTheDocument();
    expect(within(card).getByText('Family Buyer')).toBeInTheDocument();
    expect(within(card).getByText('Not scheduled')).toBeInTheDocument();
  });

  it('explains why a card cannot be dropped on Won', async () => {
    renderWithProviders(<LeadPipelinePage />);
    const card = (await screen.findByText('Anita Rao')).closest('li');
    fireEvent.dragStart(card, { dataTransfer });
    fireEvent.dragOver(column('Won'), { dataTransfer });
    fireEvent.drop(column('Won'), { dataTransfer });
    expect(await screen.findByText('A lead becomes Won only when its booking is confirmed.')).toBeInTheDocument();
    expect(leadsApi.changeStage).not.toHaveBeenCalled();
  });

  it('offers Add lead and Add stage only to people who may do them', async () => {
    const all = renderWithProviders(<LeadPipelinePage />, { permissions: ['lead:view', 'lead:create', 'settings:manage'] });
    await screen.findByText('Anita Rao');
    expect(screen.getByRole('link', { name: /add stage/i })).toHaveAttribute('href', '/settings/company?tab=pipeline');
    expect(screen.getByRole('link', { name: /new enquiry/i })).toHaveAttribute('href', '/leads/new');
    all.unmount();
    renderWithProviders(<LeadPipelinePage />, { permissions: ['lead:view'] });
    await screen.findByText('Anita Rao');
    expect(screen.queryByRole('link', { name: /add stage|new enquiry|add lead/i })).not.toBeInTheDocument();
  });
});

describe('LeadPipelinePage: reordering columns', () => {
  const stored = () => lookups.stages.map((s) => ({ ...s, active: true }));
  const grip = (name) => screen.findByRole('button', { name: new RegExp(`^Move the ${name} column`) });
  beforeEach(() => {
    window.localStorage.clear();
    settingsApi.get.mockResolvedValue({ data: { pipelineStages: stored() } });
    settingsApi.updateStages.mockResolvedValue({ data: {} });
  });

  it('saves the new order when a column is dragged onto another', async () => {
    renderWithProviders(<LeadPipelinePage />);
    const handle = await grip('Won');
    fireEvent.dragStart(handle, { dataTransfer });
    fireEvent.dragOver(column('Contacted'), { dataTransfer });
    fireEvent.drop(column('Contacted'), { dataTransfer });
    await waitFor(() => expect(settingsApi.updateStages).toHaveBeenCalledTimes(1));
    expect(settingsApi.updateStages.mock.calls[0][0].map((s) => s.key)).toEqual(['new', 'won', 'contacted', 'lost']);
    expect(leadsApi.changeStage).not.toHaveBeenCalled();
    expect(await screen.findByText('Stage order saved.')).toBeInTheDocument();
  });

  it('asks first when the move changes where new leads start', async () => {
    renderWithProviders(<LeadPipelinePage />);
    fireEvent.keyDown(await grip('Contacted'), { key: 'ArrowLeft' });
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('new enquiries will start in "Contacted"');
    expect(settingsApi.updateStages).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Change order' }));
    await waitFor(() => expect(settingsApi.updateStages).toHaveBeenCalledTimes(1));
  });

  it('shows no column handles without settings:manage', async () => {
    renderWithProviders(<LeadPipelinePage />, { permissions: ['lead:view', 'lead:update'] });
    await screen.findByText('Anita Rao');
    expect(screen.queryByRole('button', { name: /column/ })).not.toBeInTheDocument();
    expect(settingsApi.get).not.toHaveBeenCalled();
  });
});
