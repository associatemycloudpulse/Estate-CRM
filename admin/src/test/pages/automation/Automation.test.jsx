import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LeadScoreCard } from '@/features/automation/components/LeadScoreCard';
import { PropertyMatchesCard } from '@/features/automation/components/PropertyMatchesCard';
import { formToPayload } from '@/features/automation/automationFormat';
import { renderWithProviders } from '@/test/render';
import { AutomationHistoryPage } from '@/pages/automation/AutomationHistoryPage';
import { AutomationRulesPage } from '@/pages/automation/AutomationRulesPage';
import { AutomationScoringPage } from '@/pages/automation/AutomationScoringPage';

vi.mock('@/features/automation/api/automation.api', () => ({
  automationApi: {
    rules: vi.fn(), setEnabled: vi.fn(), deleteRule: vi.fn(), executions: vi.fn(), executionCounts: vi.fn(), retryExecution: vi.fn(),
    scoringConfig: vi.fn(), saveScoringConfig: vi.fn(), leadScore: vi.fn(), refreshLeadScore: vi.fn(), leadMatches: vi.fn(),
  },
}));
const { automationApi } = await import('@/features/automation/api/automation.api');

const rule = (over = {}) => ({
  id: 'r1', name: 'Call new leads', description: 'Welcome call', enabled: false, version: 1, testedCurrentVersion: false,
  trigger: { event: 'lead.created', label: 'New lead created', params: { minutes: null } },
  conditions: [], actions: [{ type: 'create_follow_up', label: 'Create follow-up', params: {} }], limits: { maxRunsPerLeadPerDay: 1, cooldownMinutes: 60 },
  stats: { runs7d: 4, succeeded7d: 3, failed7d: 1, skipped7d: 0, lastRunAt: '2026-11-19T10:00:00.000Z' }, ...over,
});
const run = (over = {}) => ({
  id: 'x1', ruleId: 'r1', ruleName: 'Call new leads', ruleVersion: 1, event: 'lead.created', eventLabel: 'New lead created', mode: 'live', status: 'failed',
  lead: { id: 'l1', name: 'Anita Rao', leadCode: 'LD-000001' }, skipReason: null, skipReasonText: null, attempts: 4, lastError: 'The template was deleted',
  actionResults: [{ index: 0, type: 'send_email_template', label: 'Send approved email template', status: 'failed', message: null, error: 'The template was deleted', resultRef: null }],
  startedAt: '2026-11-19T10:00:00.000Z', finishedAt: '2026-11-19T10:01:00.000Z', createdAt: '2026-11-19T10:00:00.000Z', ...over,
});

// jsdom has no matchMedia, which the side drawer (Offcanvas) asks for.
beforeEach(() => {
  vi.clearAllMocks();
  window.matchMedia ??= () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
});

describe('automation rules page', () => {
  it('lists rules with status and last-week numbers, and switches one on', async () => {
    automationApi.rules.mockResolvedValue({ data: [rule({ testedCurrentVersion: true }), rule({ id: 'r2', name: 'Escalate' })] });
    automationApi.setEnabled.mockResolvedValue({ data: rule({ enabled: true }) });
    renderWithProviders(<AutomationRulesPage />);
    expect(await screen.findByText('Call new leads')).toBeInTheDocument();
    expect(screen.getByText('Needs a test run')).toBeInTheDocument();
    expect(screen.getAllByText('4 runs, 1 failed').length).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole('button', { name: 'Switch on Call new leads' }));
    await waitFor(() => expect(automationApi.setEnabled).toHaveBeenCalledWith('r1', true));
  });

  it('does not offer to switch on a rule before it is tested, but can still switch one off', async () => {
    automationApi.rules.mockResolvedValue({ data: [rule(), rule({ id: 'r2', name: 'Escalate', enabled: true })] });
    renderWithProviders(<AutomationRulesPage />);
    expect(await screen.findByRole('button', { name: 'Switch on Call new leads' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Switch off Escalate' })).toBeEnabled();
    expect(automationApi.setEnabled).not.toHaveBeenCalled();
  });

  it('shows the reason when the server refuses to switch a rule on', async () => {
    automationApi.rules.mockResolvedValue({ data: [rule({ testedCurrentVersion: true })] });
    automationApi.setEnabled.mockRejectedValue(new Error('Run a test for this version of the rule before switching it on'));
    renderWithProviders(<AutomationRulesPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Switch on Call new leads' }));
    expect(await screen.findByText(/before switching it on/)).toBeInTheDocument();
  });

  it('hides create, edit and delete from people who may only view', async () => {
    automationApi.rules.mockResolvedValue({ data: [rule()] });
    renderWithProviders(<AutomationRulesPage />, { permissions: ['automation:view'] });
    await screen.findByText('Call new leads');
    expect(screen.queryByRole('link', { name: /new rule/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /delete/i })).not.toBeInTheDocument();
  });
});

describe('automation history page', () => {
  it('shows runs, a failures tab, and the result of each action with a retry', async () => {
    automationApi.executions.mockResolvedValue({ data: [run()], meta: { page: 1, limit: 20, total: 1, totalPages: 1, hasNext: false, hasPrev: false } });
    automationApi.executionCounts.mockResolvedValue({ data: { all: 5, failures: 1, succeeded: 4, skipped: 0, queued: 0 } });
    automationApi.rules.mockResolvedValue({ data: [rule()] });
    automationApi.retryExecution.mockResolvedValue({ data: run({ status: 'queued' }) });
    renderWithProviders(<AutomationHistoryPage />);
    expect(await screen.findByText('Anita Rao')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Failures, 1' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Details' }));
    const drawer = await screen.findByRole('dialog');
    expect(within(drawer).getByText('Send approved email template')).toBeInTheDocument();
    await userEvent.click(within(drawer).getByRole('button', { name: /retry failed actions/i }));
    await waitFor(() => expect(automationApi.retryExecution).toHaveBeenCalledWith('x1'));
  });

  it('asks the API for failures only on the Failures tab', async () => {
    automationApi.executions.mockResolvedValue({ data: [], meta: { page: 1, limit: 20, total: 0, totalPages: 0, hasNext: false, hasPrev: false } });
    automationApi.executionCounts.mockResolvedValue({ data: { all: 0, failures: 0, succeeded: 0, skipped: 0, queued: 0 } });
    automationApi.rules.mockResolvedValue({ data: [] });
    renderWithProviders(<AutomationHistoryPage />);
    await userEvent.click(await screen.findByRole('tab', { name: 'Failures' }));
    await waitFor(() => expect(automationApi.executions).toHaveBeenLastCalledWith(expect.objectContaining({ failures: 'true' })));
    expect(await screen.findByText('No failed runs')).toBeInTheDocument();
  });
});

describe('lead score and property matches', () => {
  it('explains the score by factor and says it is advisory', async () => {
    automationApi.leadScore.mockResolvedValue({
      data: { value: 62, category: 'medium', advisory: true, calculatedAt: '2026-11-20T09:00:00.000Z', factors: [{ key: 'budget_fit', label: 'Budget fit', points: 15, max: 20, detail: 'Within the budget' }, { key: 'buying_timeline', label: 'Buying timeline', points: 12, max: 20, detail: 'Plans to buy in 1-3 months' }] },
    });
    renderWithProviders(<LeadScoreCard leadId="l1" />);
    expect(await screen.findByText('Budget fit')).toBeInTheDocument();
    expect(screen.getByText('Within the budget')).toBeInTheDocument();
    expect(screen.getByText('Medium score')).toBeInTheDocument();
    expect(screen.getByText(/advisory only — does not change stage or Hot \/ Warm \/ Cold/i)).toBeInTheDocument();
    automationApi.refreshLeadScore.mockResolvedValue({ data: { value: 70, category: 'high', advisory: true, calculatedAt: '2026-11-20T10:00:00.000Z', factors: [] } });
    await userEvent.click(screen.getByRole('button', { name: /recalculate/i }));
    expect(await screen.findByText('High score')).toBeInTheDocument();
  });

  it('lists matches with percentage, live availability, price and the reasons', async () => {
    automationApi.leadMatches.mockResolvedValue({
      data: {
        generatedAt: '2026-11-20T09:00:00.000Z', message: null,
        matches: [{ propertyId: 'p1', title: 'Sky Villa', unitNumber: 'A-1', project: { id: 'pr1', name: 'Green Valley' }, type: 'villa', configuration: '4 BHK', city: 'Pune', locality: 'Baner', priceMinor: 900000000, availability: 'available', matchPercent: 88, rationale: [{ key: 'budget', label: 'Budget', result: 'match', note: 'Within the budget' }] }],
      },
    });
    renderWithProviders(<PropertyMatchesCard leadId="l1" currency="INR" />);
    expect(await screen.findByText(/Sky Villa/)).toBeInTheDocument();
    expect(screen.getByText('88% match')).toBeInTheDocument();
    expect(screen.getByText('Available')).toBeInTheDocument();
    expect(screen.getByText('Within the budget')).toBeInTheDocument();
    expect(screen.getByText(/does not reserve the unit/i)).toBeInTheDocument();
  });

  it('shows the server message when nothing matches', async () => {
    automationApi.leadMatches.mockResolvedValue({ data: { generatedAt: '2026-11-20T09:00:00.000Z', matches: [], message: 'This lead has no requirement recorded yet (budget, location, type).' } });
    renderWithProviders(<PropertyMatchesCard leadId="l1" currency="INR" />);
    expect(await screen.findByText(/no requirement recorded yet/)).toBeInTheDocument();
  });
});

describe('lead scoring settings', () => {
  const config = { data: { highMin: 70, mediumMin: 40, factors: [{ key: 'budget_fit', label: 'Budget fit', help: 'Inventory in budget', defaultWeight: 20, weight: 20 }, { key: 'buying_timeline', label: 'Buying timeline', help: 'How soon', defaultWeight: 20, weight: 20 }] } };

  it('saves the changed weights and thresholds', async () => {
    automationApi.scoringConfig.mockResolvedValue(config);
    automationApi.saveScoringConfig.mockResolvedValue(config);
    renderWithProviders(<AutomationScoringPage />);
    const input = await screen.findByLabelText('Budget fit');
    await userEvent.clear(input);
    await userEvent.type(input, '35');
    await userEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    await waitFor(() => expect(automationApi.saveScoringConfig).toHaveBeenCalledWith({ weights: { budget_fit: 35, buying_timeline: 20 }, mediumMin: 40, highMin: 70 }));
  });

  it('Cancel puts the saved values back without calling the API', async () => {
    automationApi.scoringConfig.mockResolvedValue(config);
    renderWithProviders(<AutomationScoringPage />);
    const input = await screen.findByLabelText('Budget fit');
    await userEvent.clear(input);
    await userEvent.type(input, '35');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(input).toHaveValue(20);
    expect(automationApi.saveScoringConfig).not.toHaveBeenCalled();
  });

  it('is read-only without automation:manage', async () => {
    automationApi.scoringConfig.mockResolvedValue(config);
    renderWithProviders(<AutomationScoringPage />, { permissions: ['automation:view'] });
    expect(await screen.findByLabelText('Budget fit')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Save settings' })).not.toBeInTheDocument();
  });
});

describe('rule form to request', () => {
  it('builds the body the API expects (lists, numbers, only the relevant trigger parameters)', () => {
    const body = formToPayload({
      name: ' Chase ', description: '',
      trigger: { event: 'lead.not_contacted', params: { minutes: '30' } },
      conditions: [{ field: 'priority', operator: 'in', value: 'hot, warm' }, { field: 'hasOwner', operator: 'eq', value: 'false' }],
      actions: [{ type: 'update_workflow_fields', params: { priority: '', addTags: 'vip, chase' } }, { type: 'create_follow_up', params: { type: 'call', dueInMinutes: '45', title: '' } }],
      limits: { maxRunsPerLeadPerDay: '2', cooldownMinutes: '30' },
    });
    expect(body).toEqual({
      name: 'Chase', description: undefined,
      trigger: { event: 'lead.not_contacted', params: { minutes: 30 } },
      conditions: [{ field: 'priority', operator: 'in', value: ['hot', 'warm'] }, { field: 'hasOwner', operator: 'eq', value: false }],
      actions: [{ type: 'update_workflow_fields', params: { addTags: ['vip', 'chase'] } }, { type: 'create_follow_up', params: { type: 'call', dueInMinutes: 45 } }],
      limits: { maxRunsPerLeadPerDay: 2, cooldownMinutes: 30 },
    });
  });
});
