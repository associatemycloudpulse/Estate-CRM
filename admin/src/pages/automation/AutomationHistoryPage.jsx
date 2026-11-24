import { useState } from 'react';
import Card from 'react-bootstrap/Card';
import Form from 'react-bootstrap/Form';
import { Link } from 'react-router-dom';
import { Button, DataTable, Drawer, PageHeader, Pagination, StackedWhen, StatusBadge, Tabs } from '@/components/ui';
import { leadDetailPath } from '@/constants/routePaths';
import { AutomationNav } from '@/features/automation/components/AutomationNav';
import { useAutomationRules, useExecutionCounts, useExecutions, useRetryExecution } from '@/features/automation/hooks/useAutomation';
import { useNotice } from '@/hooks/useNotice';
import { can } from '@/lib/permissions/can';
import { formatDate } from '@/lib/utils/format';
import { useAuthStore } from '@/store/auth.store';
import './AutomationPages.css';

const REF_LABEL = { follow_up: 'Follow-up', communication: 'Message', user: 'Agent' };

/** What happened when the rules ran: every run, the failures on their own tab, and the result of each action. */
export function AutomationHistoryPage() {
  const permissions = useAuthStore((s) => s.permissions);
  const canManage = can(permissions, 'automation:manage');
  const { show } = useNotice();
  const [filters, setFilters] = useState({ tab: 'all', ruleId: '', mode: '', page: 1 });
  const [openId, setOpenId] = useState(null);
  const counts = useExecutionCounts();
  const rules = useAutomationRules({});
  const params = { limit: 20, page: filters.page, ruleId: filters.ruleId || undefined, mode: filters.mode || undefined, failures: filters.tab === 'failures' ? 'true' : undefined };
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

  const columns = [
    { key: 'when', header: 'Time', render: (r) => <StackedWhen value={r.createdAt} /> },
    { key: 'rule', header: 'Rule', render: (r) => <span className="crm-strong">{r.ruleName ?? '—'}</span> },
    {
      key: 'lead',
      header: 'Lead',
      render: (r) => (r.lead.name ? <Link to={leadDetailPath(r.lead.id)} className="crm-link">{r.lead.name} <span className="crm-muted">{r.lead.leadCode}</span></Link> : '—'),
    },
    { key: 'event', header: 'Trigger', render: (r) => r.eventLabel },
    {
      key: 'status',
      header: 'Result',
      render: (r) => (
        <div className="crm-stack crm-stack--xs">
          <div className="crm-cluster crm-cluster--inline">
            <StatusBadge domain="automation" value={r.status} />
            {r.mode === 'test' ? <StatusBadge tone="info" dot={false}>Test</StatusBadge> : null}
          </div>
          {r.skipReasonText ? <span className="crm-small crm-muted crm-cell-wrap">{r.skipReasonText}</span> : null}
          {r.lastError && r.status !== 'succeeded' ? <span className="crm-small crm-danger-text crm-cell-wrap">{r.lastError}</span> : null}
        </div>
      ),
    },
    { key: 'ops', header: '', align: 'end', render: (r) => <Button size="sm" onClick={() => setOpenId(r.id)}>Details</Button> },
  ];

  return (
    <div className="crm-stack crm-stack--lg">
      <PageHeader title="Automation run history" subtitle="Every run of every rule." />
      <AutomationNav />
      <Card body className="crm-stack">
        <Tabs
          ariaLabel="Run history views"
          activeKey={filters.tab}
          onChange={(tab) => setFilters((f) => ({ ...f, tab, page: 1 }))}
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
        </div>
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
