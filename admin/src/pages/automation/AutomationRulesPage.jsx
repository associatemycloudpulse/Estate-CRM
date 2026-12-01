import { useRef, useState } from 'react';
import Card from 'react-bootstrap/Card';
import Form from 'react-bootstrap/Form';
import { ExclamationTriangle, Lightning, ListCheck, PlayCircle, PlusLg } from 'react-bootstrap-icons';
import { Link, useNavigate } from 'react-router-dom';
import { Button, ConfirmDialog, DataTable, PageHeader, StackedWhen, StatCard, StatusBadge } from '@/components/ui';
import { ROUTES, automationEditPath } from '@/constants/routePaths';
import { AutomationNav } from '@/features/automation/components/AutomationNav';
import { useAutomationRules, useDeleteRule, useSetRuleEnabled } from '@/features/automation/hooks/useAutomation';
import { useNotice } from '@/hooks/useNotice';
import { can } from '@/lib/permissions/can';
import { scrollToSection } from '@/lib/ui/scrollToSection';
import { useAuthStore } from '@/store/auth.store';
import './AutomationPages.css';

/** Every workflow rule with whether it is on, whether it was tested, and how its last week went. */
export function AutomationRulesPage() {
  const permissions = useAuthStore((s) => s.permissions);
  const canManage = can(permissions, 'automation:manage');
  const { show } = useNotice();
  const [enabledFilter, setEnabledFilter] = useState('');
  const rules = useAutomationRules(enabledFilter ? { enabled: enabledFilter } : {});
  const setEnabled = useSetRuleEnabled();
  const remove = useDeleteRule();
  const [toDelete, setToDelete] = useState(null);
  const rows = rules.data?.data ?? [];
  // The cards count every rule, whatever the list below is filtered to.
  const allRules = useAutomationRules({});
  const all = allRules.data?.data ?? [];
  const listRef = useRef(null);
  const navigate = useNavigate();

  function showRules(filter) {
    setEnabledFilter(filter);
    scrollToSection(listRef);
  }
  // The two "last 7 days" cards open the run history on the same window: live runs only.
  const showRuns = (extra = '') => navigate(`${ROUTES.automationHistory}?days=7&mode=live${extra}`);

  async function toggle(rule) {
    try {
      await setEnabled.mutateAsync({ id: rule.id, enabled: !rule.enabled });
      show(rule.enabled ? `"${rule.name}" is switched off.` : `"${rule.name}" is switched on.`);
    } catch (error) {
      show(error.message, 'danger');
    }
  }

  const sum = (key) => all.reduce((n, r) => n + (r.stats?.[key] ?? 0), 0);

  const columns = [
    {
      key: 'name',
      header: 'Rule',
      render: (r) => (
        <div className="crm-stack crm-stack--xs">
          <Link to={automationEditPath(r.id)} className="crm-link crm-strong">
            {r.name}
          </Link>
          {r.description ? <span className="crm-small crm-muted crm-cell-wrap">{r.description}</span> : null}
        </div>
      ),
    },
    { key: 'trigger', header: 'When', render: (r) => r.trigger.label + (r.trigger.params.minutes ? ` (${r.trigger.params.minutes} min)` : '') },
    { key: 'actions', header: 'Then', render: (r) => <span className="crm-cell-wrap">{r.actions.map((a) => a.label).join(', ')}</span> },
    {
      key: 'status',
      header: 'Status',
      render: (r) => (
        <div className="crm-stack crm-stack--xs">
          <StatusBadge tone={r.enabled ? 'success' : 'neutral'}>{r.enabled ? 'On' : 'Off'}</StatusBadge>
          {!r.testedCurrentVersion ? <span className="crm-small crm-muted">Needs a test run</span> : null}
        </div>
      ),
    },
    { key: 'week', header: 'Last 7 days', render: (r) => (r.stats.runs7d ? `${r.stats.runs7d} runs${r.stats.failed7d ? `, ${r.stats.failed7d} failed` : ''}` : 'No runs') },
    { key: 'last', header: 'Last run', render: (r) => (r.stats.lastRunAt ? <StackedWhen value={r.stats.lastRunAt} /> : '—') },
    {
      key: 'ops',
      header: '',
      align: 'end',
      render: (r) =>
        canManage ? (
          <div className="crm-cluster crm-cluster--end crm-cluster--nowrap">
            {/* Same rule as the editor: an untested version cannot be switched on ("Needs a test run" says why). */}
            <Button
              size="sm"
              onClick={() => toggle(r)}
              disabled={setEnabled.isPending || (!r.enabled && !r.testedCurrentVersion)}
              title={!r.enabled && !r.testedCurrentVersion ? 'Run a test first (Edit / test)' : undefined}
              aria-label={`${r.enabled ? 'Switch off' : 'Switch on'} ${r.name}`}
            >
              {r.enabled ? 'Switch off' : 'Switch on'}
            </Button>
            <Button size="sm" as={Link} to={automationEditPath(r.id)}>
              Edit / test
            </Button>
            <Button size="sm" variant="danger" onClick={() => setToDelete(r)} aria-label={`Delete ${r.name}`}>
              Delete
            </Button>
          </div>
        ) : null,
    },
  ];

  return (
    <div className="crm-stack crm-stack--lg">
      <PageHeader
        title="Automation"
        subtitle="Rules that follow up on leads for you."
        actions={
          canManage ? (
            <Button as={Link} to={ROUTES.automationNew} variant="primary" icon={<PlusLg aria-hidden />}>
              New rule
            </Button>
          ) : null
        }
      />
      <AutomationNav />
      <div className="crm-grid crm-grid--lg">
        <div className="crm-col-6 crm-col-md-3">
          <StatCard label="Rules" value={all.length} icon={<ListCheck />} loading={allRules.isLoading} hint="Created" onClick={() => showRules('')} />
        </div>
        <div className="crm-col-6 crm-col-md-3">
          <StatCard label="Switched on" value={all.filter((r) => r.enabled).length} icon={<Lightning />} tone="success" loading={allRules.isLoading} hint="Running now" active={enabledFilter === 'true'} onClick={() => showRules('true')} />
        </div>
        <div className="crm-col-6 crm-col-md-3">
          <StatCard label="Runs" value={sum('runs7d')} icon={<PlayCircle />} loading={allRules.isLoading} hint="Last 7 days" onClick={() => showRuns()} />
        </div>
        <div className="crm-col-6 crm-col-md-3">
          <StatCard label="Failed runs" value={sum('failed7d')} icon={<ExclamationTriangle />} tone="danger" loading={allRules.isLoading} hint="Last 7 days" onClick={() => showRuns('&tab=failures')} />
        </div>
      </div>
      <Card ref={listRef} body className="crm-stack">
        <Form.Select aria-label="Filter by status" value={enabledFilter} onChange={(e) => setEnabledFilter(e.target.value)} className="crm-fit">
          <option value="">All rules</option>
          <option value="true">Switched on</option>
          <option value="false">Switched off</option>
        </Form.Select>
        <DataTable
          caption="Automation rules"
          columns={columns}
          rows={rows}
          loading={rules.isLoading}
          error={rules.isError ? rules.error : null}
          onRetry={() => rules.refetch()}
          loadingLabel="Loading rules"
          emptyTitle="No rules yet"
          emptyDescription="A rule says: when something happens to a lead, do this. Every rule is tested before it can be switched on."
          maxHeight="32rem"
        />
      </Card>
      {toDelete ? (
        <ConfirmDialog
          title={`Delete "${toDelete.name}"?`}
          description="The rule stops running. Its run history is kept."
          confirmText="Delete rule"
          danger
          onClose={() => setToDelete(null)}
          onConfirm={async () => {
            await remove.mutateAsync(toDelete.id);
            show('Rule deleted.');
          }}
        />
      ) : null}
    </div>
  );
}
