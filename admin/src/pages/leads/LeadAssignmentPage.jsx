import { useState } from 'react';
import Card from 'react-bootstrap/Card';
import Form from 'react-bootstrap/Form';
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
} from '@/components/ui';
import { companySettingsPath, leadDetailPath } from '@/constants/routePaths';
import { blockedLabel } from '@/features/agents/agentFormat';
import { WorkloadBar } from '@/features/agents/components/WorkloadBar';
import { useAgentWorkload } from '@/features/agents/hooks/useAgents';
import { AssignModal } from '@/features/leads/components/AssignModal';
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
};

/** The unassigned queue: tick leads, pick an agent, assign in bulk. In automatic mode this holds only leads nobody could take. */
export function LeadAssignmentPage() {
  const permissions = useAuthStore((s) => s.permissions);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState(() => new Set());
  const [assigning, setAssigning] = useState(false);
  const { notice, show, clear } = useNotice();

  const queue = useLeads({ unassigned: true, archived: 'exclude', page, limit: PAGE_SIZE, sort: 'createdAt' });
  const owners = useUserOptions(true);
  const lookups = useLookups();
  const bulkAssign = useBulkAssign();
  const workload = useAgentWorkload(true);

  const mode = lookups.data?.data.assignmentMode;
  const rows = queue.data?.data ?? [];
  const allSelected = rows.length > 0 && rows.every((r) => selected.has(r.id));

  function toggle(id) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAll() {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allSelected) rows.forEach((r) => next.delete(r.id));
      else rows.forEach((r) => next.add(r.id));
      return next;
    });
  }

  async function handleAssign(choice) {
    const res = await bulkAssign.mutateAsync({ ...choice, leadIds: [...selected] });
    const { assigned, skipped } = res.data;
    setAssigning(false);
    setSelected(new Set());
    show(
      skipped.length
        ? `Assigned ${assigned} lead(s). Skipped ${skipped.length}: ${[...new Set(skipped.map((s) => SKIP_TEXT[s.reason] ?? s.reason))].join(', ')}.`
        : `Assigned ${assigned} lead${assigned === 1 ? '' : 's'}.`,
    );
  }

  let body;
  if (queue.isLoading) {
    body = <LoadingSkeleton variant="table" count={5} columns={5} label="Loading unassigned leads" />;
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
        <div className="table-responsive">
          <Table hover className="crm-table">
            <thead>
              <tr>
                <th scope="col" className="crm-col-check">
                  <Form.Check type="checkbox" aria-label="Select all leads on this page" checked={allSelected} onChange={toggleAll} />
                </th>
                <th scope="col">Lead</th>
                <th scope="col">Source</th>
                <th scope="col">Priority</th>
                <th scope="col">Waiting since</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((lead) => (
                <tr key={lead.id}>
                  <td>
                    <Form.Check
                      type="checkbox"
                      aria-label={`Select ${lead.name}`}
                      checked={selected.has(lead.id)}
                      onChange={() => toggle(lead.id)}
                    />
                  </td>
                  <td>
                    <Link to={leadDetailPath(lead.id)} className="crm-strong crm-link">
                      {lead.name}
                    </Link>
                    <div className="crm-small crm-muted">{lead.leadCode}</div>
                  </td>
                  <td>{lead.sourceName ?? '—'}</td>
                  <td>
                    <StatusBadge domain="leadPriority" value={lead.priority} size="sm" />
                  </td>
                  <td className="crm-muted">{formatDate(lead.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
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

      <div className="crm-cluster">
        <Button variant="primary" disabled={selected.size === 0} onClick={() => setAssigning(true)}>
          Assign selected{selected.size ? ` (${selected.size})` : ''}
        </Button>
        {selected.size ? (
          <Button variant="link" onClick={() => setSelected(new Set())}>
            Clear selection
          </Button>
        ) : null}
      </div>

      {body}

      {assigning ? (
        <AssignModal
          title={`Assign ${selected.size} lead${selected.size === 1 ? '' : 's'}`}
          description="They all go to the same person. You can reassign any lead later."
          owners={owners.data?.data ?? []}
          onClose={() => setAssigning(false)}
          onSubmit={handleAssign}
        />
      ) : null}
    </div>
  );
}
