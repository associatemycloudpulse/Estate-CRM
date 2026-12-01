import { useState } from 'react';
import Card from 'react-bootstrap/Card';
import Dropdown from 'react-bootstrap/Dropdown';
import Table from 'react-bootstrap/Table';
import { Link } from 'react-router-dom';
import {
  Button,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  NoticeBanner,
  PageHeader,
  Pagination,
  StatusBadge,
  FloatingMenu,
} from '@/components/ui';
import { companySettingsPath, leadDetailPath } from '@/constants/routePaths';
import { blockedLabel, workloadLabel } from '@/features/agents/agentFormat';
import { WorkloadBar } from '@/features/agents/components/WorkloadBar';
import { useAgentWorkload } from '@/features/agents/hooks/useAgents';
import { useBulkAssign, useLeads, useUserOptions } from '@/features/leads/hooks/useLeads';
import { useLookups } from '@/features/settings/hooks/useSettings';
import './LeadAssignmentPage.css';
import { useNotice } from '@/hooks/useNotice';
import { can } from '@/lib/permissions/can';
import { formatDate } from '@/lib/utils/format';
import { useAuthStore } from '@/store/auth.store';

const PAGE_SIZE = 10;
const SKIP_TEXT = {
  not_found: 'not available',
  archived: 'archived',
  already_assigned: 'already assigned',
  at_capacity: 'agent at capacity',
  conflict: 'assigned by someone else meanwhile',
  reassign_forbidden: 'you cannot reassign it',
  outside_team: 'not in your team',
};

/** The unassigned queue: each lead has its own Assign menu (pick an agent). In automatic mode this holds only leads nobody could take. */
export function LeadAssignmentPage() {
  const permissions = useAuthStore((s) => s.permissions);
  const [page, setPage] = useState(1);
  const { notice, show, clear } = useNotice();

  const queue = useLeads({ unassigned: true, archived: 'exclude', page, limit: PAGE_SIZE, sort: 'createdAt' });
  const owners = useUserOptions(true);
  const lookups = useLookups();
  const bulkAssign = useBulkAssign();
  const workload = useAgentWorkload(true);

  const mode = lookups.data?.data.assignmentMode;
  const rows = queue.data?.data ?? [];
  const ownerList = owners.data?.data ?? [];
  const byId = new Map((workload.data?.data.agents ?? []).map((a) => [a.id, a.workload]));

  async function handleAssign(lead, ownerId, { allowUnavailable = false } = {}) {
    try {
      const res = await bulkAssign.mutateAsync({
        ownerId,
        leadIds: [lead.id],
        ...(allowUnavailable ? { allowUnavailable: true } : {}),
      });
      const { assigned, skipped } = res.data;
      show(
        skipped.length
          ? `Assigned ${assigned} lead(s). Skipped ${skipped.length}: ${[...new Set(skipped.map((s) => SKIP_TEXT[s.reason] ?? s.reason))].join(', ')}.`
          : `Assigned ${lead.name}.`,
      );
    } catch (error) {
      if (error.code === 'AGENT_UNAVAILABLE') {
        const ok = window.confirm(`${error.message.replace(/\s*Confirm to assign anyway\.?$/, '')}\n\nAssign anyway?`);
        if (ok) return handleAssign(lead, ownerId, { allowUnavailable: true });
        return;
      }
      show(error.message || 'Could not assign the lead.', 'danger');
    }
  }

  let body;
  if (queue.isLoading) {
    body = <LoadingSkeleton variant="table" count={5} columns={6} label="Loading unassigned leads" />;
  } else if (queue.isError) {
    body = (
      <ErrorState
        kind={queue.error?.status === 403 ? 'forbidden' : 'error'}
        onRetry={() => queue.refetch()}
        retrying={queue.isFetching}
      />
    );
  } else if (!rows.length) {
    body = (
      <EmptyState
        title="The unassigned queue is clear"
        description={
          mode === 'automatic'
            ? 'New leads are being assigned automatically.'
            : 'Every lead has an owner. New enquiries will wait here until you assign them.'
        }
      />
    );
  } else {
    body = (
      <>
        <Card className="crm-queue-card">
        <div className="table-responsive">
          <Table hover className="crm-table crm-queue">
            <thead>
              <tr>
                <th scope="col">ID</th>
                <th scope="col">Lead</th>
                <th scope="col">Source</th>
                <th scope="col">Temperature</th>
                <th scope="col">Waiting since</th>
                <th scope="col" className="crm-queue__assign">
                  Assign
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((lead) => {
                const [day, time] = formatDate(lead.createdAt).split(', ');
                return (
                  <tr key={lead.id}>
                    <td className="crm-muted crm-nowrap">{lead.leadCode}</td>
                    <td>
                      <Link to={leadDetailPath(lead.id)} className="crm-strong crm-link">
                        {lead.name}
                      </Link>
                    </td>
                    <td>{lead.sourceName ?? '—'}</td>
                    <td>
                      <StatusBadge domain="leadPriority" value={lead.priority} size="sm" />
                    </td>
                    <td className="crm-nowrap">
                      <div>{day}</div>
                      {time ? <div className="crm-small crm-muted">{time}</div> : null}
                    </td>
                    <td className="crm-queue__assign">
                      {/* Opens above the button; flips below only when there is no room above. */}
                      <Dropdown align="end" drop="up">
                        <Dropdown.Toggle size="sm" variant="outline-secondary" id={`assign-${lead.id}`} aria-label={`Assign ${lead.name}`} disabled={bulkAssign.isPending || !ownerList.length}>
                          Assign
                        </Dropdown.Toggle>
                        <FloatingMenu className="crm-assign-bar__menu">
                          {!ownerList.length ? (
                            <Dropdown.Item disabled>No agents available</Dropdown.Item>
                          ) : (
                            ownerList.map((o) => {
                              const load = byId.get(o.id);
                              const blocked = load && !load.canTakeLeads ? blockedLabel(load.blockedReason) : null;
                              const detail = load ? `${workloadLabel(load)}${blocked ? ` · ${blocked}` : ''}` : o.roleName || '';
                              return (
                                <Dropdown.Item key={o.id} onClick={() => handleAssign(lead, o.id)} disabled={bulkAssign.isPending}>
                                  <span className="crm-assign-bar__name">{o.name}</span>
                                  {detail ? <span className="crm-assign-bar__detail">{detail}</span> : null}
                                </Dropdown.Item>
                              );
                            })
                          )}
                        </FloatingMenu>
                      </Dropdown>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        </div>
        </Card>
        <Pagination meta={queue.data.meta} onPageChange={setPage} className="crm-mt-3" />
      </>
    );
  }

  return (
    <div className="crm-stack crm-stack--lg">
      <PageHeader
        title="Lead Distribution"
        subtitle="Leads that have no owner yet."
        titleExtra={
          mode ? (
            <StatusBadge tone={mode === 'automatic' ? 'info' : 'neutral'} dot={false}>
              {mode === 'automatic' ? 'Automatic mode' : 'Manual mode'}
            </StatusBadge>
          ) : null
        }
        actions={
          can(permissions, 'settings:view') ? (
            <Button as={Link} to={companySettingsPath('assignment')}>
              Assignment settings
            </Button>
          ) : null
        }
      />
      <NoticeBanner notice={notice} onClose={clear} />
      {mode === 'automatic' ? (
        <div className="alert alert-info crm-flush" role="note">
          Automatic mode is on. Leads shown here could not be matched to an available agent. Assign them manually, or check agent
          availability and capacity.
        </div>
      ) : null}

      <Card body>
        <h2 className="crm-card-title crm-card-title--spaced">Agent workload</h2>
        {workload.isLoading ? (
          <LoadingSkeleton count={2} label="Loading agent workload" />
        ) : workload.isError ? (
          <div className="crm-small crm-muted">Agent workload is not available for your role.</div>
        ) : !workload.data.data.agents.length ? (
          <div className="crm-small crm-muted">No active agents yet.</div>
        ) : (
          <>
            <div className="crm-small crm-muted crm-mb-2">
              {workload.data.data.totals.available} of {workload.data.data.totals.agents} agents can take new leads ·{' '}
              {workload.data.data.totals.openLeads} open leads in total
            </div>
            <div className="table-responsive">
              <Table size="sm" className="crm-table crm-table--scroll crm-workload" aria-label="Agent workload">
                <thead>
                  <tr>
                    <th scope="col">Agent</th>
                    <th scope="col">Team</th>
                    <th scope="col" className="crm-workload__open">Open leads</th>
                    <th scope="col" className="crm-workload__hot">Hot</th>
                    <th scope="col">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {workload.data.data.agents.map((a) => (
                    <tr key={a.id}>
                      <td className="crm-strong">{a.name}</td>
                      <td>{a.teamName ?? '—'}</td>
                      <td className="crm-workload__open">
                        <WorkloadBar workload={a.workload} />
                      </td>
                      <td className="crm-workload__hot">{a.workload.hotLeads}</td>
                      <td>
                        {a.workload.canTakeLeads ? (
                          <StatusBadge tone="success" size="sm" dot={false}>
                            Available
                          </StatusBadge>
                        ) : (
                          <StatusBadge tone="warning" size="sm" dot={false}>
                            {blockedLabel(a.workload.blockedReason)}
                          </StatusBadge>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>
          </>
        )}
      </Card>

      {body}
    </div>
  );
}
