import { useRef, useState } from 'react';
import Card from 'react-bootstrap/Card';
import Form from 'react-bootstrap/Form';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle, ListCheck, SkipForward, XCircle } from 'react-bootstrap-icons';
import { Button, DataTable, Drawer, PageHeader, Pagination, StackedWhen, StatTiles, StatusBadge, Tabs } from '@/components/ui';
import { CountUp } from '@/components/ui/CountUp';
import { leadDetailPath } from '@/constants/routePaths';
import { AutomationNav } from '@/features/automation/components/AutomationNav';
import { useAutomationRules, useExecutionCounts, useExecutions, useRetryExecution } from '@/features/automation/hooks/useAutomation';
import { useNotice } from '@/hooks/useNotice';
import { can } from '@/lib/permissions/can';
import { scrollToSection } from '@/lib/ui/scrollToSection';
import { formatDate } from '@/lib/utils/format';
import { useAuthStore } from '@/store/auth.store';
import './AutomationPages.css';
import './AutomationHistoryPage.css';

const REF_LABEL = { follow_up: 'Follow-up', communication: 'Message', user: 'Agent' };

/** The headline counts above the list: [key in the counts reply, name, colour, icon]. */
const STATS = [
  ['all', 'All runs', 'accent', ListCheck],
  ['succeeded', 'Succeeded', 'good', CheckCircle],
  ['failures', 'Failed', 'bad', XCircle],
  ['skipped', 'Skipped', 'warn', SkipForward],
];

/** What happened when the rules ran: every run, the failures on their own tab, and the result of each action. */
export function AutomationHistoryPage() {
  const permissions = useAuthStore((s) => s.permissions);
  const canManage = can(permissions, 'automation:manage');
  const { show } = useNotice();
  const [search] = useSearchParams(); // the rules page links here already filtered
  const [filters, setFilters] = useState(() => ({
    tab: search.get('tab') === 'failures' ? 'failures' : 'all',
    ruleId: '',
    mode: search.get('mode') === 'live' ? 'live' : '',
    status: '',
    days: search.get('days') === '7' ? '7' : '',
    page: 1,
  }));
  const listRef = useRef(null);
  const [openId, setOpenId] = useState(null);
  const counts = useExecutionCounts();
  const rules = useAutomationRules({});
  const params = { limit: 20, page: filters.page, ruleId: filters.ruleId || undefined, mode: filters.mode || undefined, failures: filters.tab === 'failures' ? 'true' : undefined, status: filters.status || undefined, days: filters.days || undefined };
  const runs = useExecutions(params);
  const retry = useRetryExecution();
  const open = runs.data?.data.find((r) => r.id === openId);
  const set = (key) => (e) => setFilters((f) => ({ ...f, [key]: e.target.value, page: 1 }));

  async function retryRun(run) {
    try {
      await retry.mutateAsync(run.id);
      show('The run was queued again. Actions that already worked are not repeated.');
      setOpenId(null);
    } catch (error) {
      show(error.message, 'danger');
    }
  }

  /** A total counts the live runs of all time, so clicking it shows exactly those. */
  function showTotal(key) {
    setFilters({ tab: key === 'failures' ? 'failures' : 'all', status: key === 'succeeded' || key === 'skipped' ? key : '', ruleId: '', mode: 'live', days: '', page: 1 });
    scrollToSection(listRef);
  }
  const isShown = (key) =>
    filters.mode === 'live' && !filters.days && !filters.ruleId && (key === 'failures' ? filters.tab === 'failures' : filters.tab === 'all' && filters.status === (key === 'all' ? '' : key));

  const columns = [
    { key: 'when', header: 'Time', render: (r) => <StackedWhen value={r.createdAt} /> },
    { key: 'rule', header: 'Rule', render: (r) => <span className="crm-strong">{r.ruleName ?? '—'}</span> },
    {
      key: 'lead',
      header: 'Lead',
      render: (r) =>
        r.lead.name ? (
          <Link to={leadDetailPath(r.lead.id)} className="crm-link crm-runs__lead">
            <span>{r.lead.name}</span>
            <span className="crm-runs__code">{r.lead.leadCode}</span>
          </Link>
        ) : (
          '—'
        ),
    },
    { key: 'event', header: 'Trigger', render: (r) => r.eventLabel },
    {
      key: 'status',
      header: 'Result',
      render: (r) => (
        <div className="crm-runs__result">
          <div className="crm-runs__badges">
            <StatusBadge domain="automation" value={r.status} />
            {r.mode === 'test' ? <StatusBadge tone="info" dot={false}>Test</StatusBadge> : null}
          </div>
          {r.skipReasonText ? <p className="crm-runs__why">{r.skipReasonText}</p> : null}
          {r.lastError && r.status !== 'succeeded' ? <p className="crm-runs__why crm-runs__why--error">{r.lastError}</p> : null}
        </div>
      ),
    },
    {
      key: 'ops',
      header: '',
      align: 'end',
      render: (r) => (
        <Button size="sm" variant="primary" className="crm-runs__details" onClick={() => setOpenId(r.id)}>
          Details
        </Button>
      ),
    },
  ];

  return (
    <div className="crm-stack crm-stack--lg">
      <PageHeader title="Automation run history" subtitle="Every run of every rule." />
      <AutomationNav />
      {counts.data ? (
        <StatTiles
          label="Run totals"
          items={STATS.map(([key, label, tone, Icon]) => ({ key, label, tone, icon: <Icon />, value: <CountUp to={counts.data.data[key] ?? 0} />, active: isShown(key), onClick: () => showTotal(key) }))}
        />
      ) : null}
      <Card ref={listRef} body className="crm-stack">
        <Tabs
          ariaLabel="Run history views"
          activeKey={filters.tab}
          onChange={(tab) => setFilters((f) => ({ ...f, tab, status: '', page: 1 }))}
          items={[
            { key: 'all', label: 'All runs', count: counts.data?.data.all },
            { key: 'failures', label: 'Failures', count: counts.data?.data.failures },
          ]}
        />
        <div className="crm-cluster">
          <Form.Select aria-label="Filter by rule" value={filters.ruleId} onChange={set('ruleId')} className="crm-fit">
            <option value="">All rules</option>
            {(rules.data?.data ?? []).map((r) => (
              <option key={r.id} value={r.id}>{r.name}</option>
            ))}
          </Form.Select>
          <Form.Select aria-label="Filter by run type" value={filters.mode} onChange={set('mode')} className="crm-fit">
            <option value="">Live and test runs</option>
            <option value="live">Live runs</option>
            <option value="test">Test runs</option>
          </Form.Select>
          {filters.tab === 'all' ? (
            <Form.Select aria-label="Filter by result" value={filters.status} onChange={set('status')} className="crm-fit">
              <option value="">Any result</option>
              <option value="succeeded">Succeeded</option>
              <option value="skipped">Skipped</option>
            </Form.Select>
          ) : null}
          <Form.Select aria-label="Filter by period" value={filters.days} onChange={set('days')} className="crm-fit">
            <option value="">Any time</option>
            <option value="7">Last 7 days</option>
          </Form.Select>
        </div>
        <div className="crm-runs__table">
        <DataTable
          caption="Automation runs"
          columns={columns}
          rows={runs.data?.data}
          loading={runs.isLoading}
          error={runs.isError ? runs.error : null}
          onRetry={() => runs.refetch()}
          loadingLabel="Loading runs"
          emptyTitle={filters.tab === 'failures' ? 'No failed runs' : 'No runs yet'}
          emptyDescription="Runs appear here as soon as a switched-on rule meets its trigger, or when a rule is tested."
          maxHeight="32rem"
        />
        </div>
        {runs.data ? <Pagination meta={runs.data.meta} onPageChange={(page) => setFilters((f) => ({ ...f, page }))} /> : null}
      </Card>
      <Drawer open={Boolean(open)} title={open ? `${open.ruleName ?? 'Run'} · ${open.lead.leadCode ?? ''}` : ''} onClose={() => setOpenId(null)}>
        {open ? (
          <div className="crm-stack crm-stack--sm">
            <div className="crm-cluster crm-cluster--inline">
              <StatusBadge domain="automation" value={open.status} />
              {open.mode === 'test' ? <StatusBadge tone="info" dot={false}>Test run: nothing was changed</StatusBadge> : null}
            </div>
            <dl className="crm-automation-facts">
              <dt>Trigger</dt><dd>{open.eventLabel}</dd>
              <dt>Rule version</dt><dd>{open.ruleVersion}</dd>
              <dt>Attempts</dt><dd>{open.attempts}</dd>
              <dt>Started</dt><dd>{open.startedAt ? formatDate(open.startedAt) : '—'}</dd>
              <dt>Finished</dt><dd>{open.finishedAt ? formatDate(open.finishedAt) : '—'}</dd>
            </dl>
            {open.skipReasonText ? <p className="crm-flush">{open.skipReasonText}</p> : null}
            <h3 className="crm-card-title">Actions</h3>
            {open.actionResults.length ? (
              <ol className="crm-automation-results">
                {open.actionResults.map((r) => (
                  <li key={r.index} className="crm-automation-results__item">
                    <div className="crm-cluster crm-cluster--between">
                      <span className="crm-strong">{r.label}</span>
                      <StatusBadge domain="automation" value={r.status} />
                    </div>
                    <span className="crm-small">{r.error ?? r.message}</span>
                    {r.resultRef ? <span className="crm-small crm-muted">{REF_LABEL[r.resultRef.kind] ?? r.resultRef.kind} created (ref {r.resultRef.id.slice(-6)})</span> : null}
                  </li>
                ))}
              </ol>
            ) : (
              <p className="crm-muted crm-flush">No action ran.</p>
            )}
            {canManage && open.mode === 'live' && ['failed', 'partially_failed'].includes(open.status) ? (
              <Button variant="primary" loading={retry.isPending} onClick={() => retryRun(open)}>
                Retry failed actions
              </Button>
            ) : null}
          </div>
        ) : null}
      </Drawer>
    </div>
  );
}
