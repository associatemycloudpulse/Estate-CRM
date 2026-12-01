import { useState } from 'react';
import Card from 'react-bootstrap/Card';
import Form from 'react-bootstrap/Form';
import Table from 'react-bootstrap/Table';
import { Link } from 'react-router-dom';
import { Button, EmptyState, ErrorState, LoadingSkeleton, Pagination, StatusBadge } from '@/components/ui';
import { leadDetailPath } from '@/constants/routePaths';
import { AssignModal } from '@/features/leads/components/AssignModal';
import { useAssignLead, useLeads } from '@/features/leads/hooks/useLeads';
import { useLeadAssigner } from '@/lib/permissions/teams';

/** One team's leads: who has each, and assign or reassign inside the team. */
export function TeamLeads({ teamId, onMessage }) {
  const [filter, setFilter] = useState({ page: 1, owner: 'all' });
  const [target, setTarget] = useState(null);
  const leads = useLeads({
    teamId,
    archived: 'exclude',
    page: filter.page,
    limit: 10,
    sort: '-createdAt',
    ...(filter.owner === 'unassigned' ? { unassigned: true } : {}),
  });
  const assign = useAssignLead();
  const { owners, mayAssign } = useLeadAssigner();
  const rows = leads.data?.data ?? [];
  const teamAgents = owners.filter((o) => o.teamId === teamId);

  let body;
  if (leads.isLoading) {
    body = <LoadingSkeleton variant="table" count={5} columns={5} label="Loading team leads" />;
  } else if (leads.isError) {
    body = <ErrorState compact kind={leads.error?.status === 403 ? 'forbidden' : 'error'} onRetry={() => leads.refetch()} />;
  } else if (!rows.length) {
    body = <EmptyState compact title={filter.owner === 'unassigned' ? 'No lead is waiting for an agent' : 'This team has no leads yet'} />;
  } else {
    body = (
      <>
        <div className="table-responsive">
          <Table hover className="crm-table" aria-label="Team leads">
            <thead>
              <tr>
                <th scope="col">Lead</th>
                <th scope="col">Temperature</th>
                <th scope="col">Stage</th>
                <th scope="col">Assigned to</th>
                <th scope="col" className="crm-end">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((lead) => (
                <tr key={lead.id}>
                  <td>
                    <Link to={leadDetailPath(lead.id)} className="crm-strong crm-link">
                      {lead.name}
                    </Link>
                    <div className="crm-small crm-muted">{lead.leadCode}</div>
                  </td>
                  <td>
                    <StatusBadge domain="leadPriority" value={lead.priority} size="sm" />
                  </td>
                  <td>
                    <StatusBadge domain="leadStage" value={lead.stageCategory} size="sm" />
                  </td>
                  <td>
                    {lead.ownerName ?? (
                      <StatusBadge tone="warning" size="sm" dot={false}>
                        Unassigned
                      </StatusBadge>
                    )}
                  </td>
                  <td className="crm-end">
                    {mayAssign(lead) ? (
                      <Button size="sm" variant={lead.ownerId ? undefined : 'primary'} aria-label={`${lead.ownerId ? 'Reassign' : 'Assign'} ${lead.name}`} onClick={() => setTarget(lead)}>
                        {lead.ownerId ? 'Reassign' : 'Assign'}
                      </Button>
                    ) : (
                      <span className="crm-muted">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
        <Pagination meta={leads.data.meta} onPageChange={(page) => setFilter((f) => ({ ...f, page }))} className="crm-mt-3" />
      </>
    );
  }

  return (
    <Card body>
      <div className="crm-cluster crm-cluster--between crm-mb-2">
        <h2 className="crm-card-title crm-flush">Team leads</h2>
        <Form.Select aria-label="Show leads" className="crm-fit" value={filter.owner} onChange={(e) => setFilter({ owner: e.target.value, page: 1 })}>
          <option value="all">All leads</option>
          <option value="unassigned">Unassigned only</option>
        </Form.Select>
      </div>
      {body}
      {target ? (
        <AssignModal
          title={target.ownerId ? `Reassign ${target.name}` : `Assign ${target.name}`}
          owners={teamAgents}
          currentOwnerId={target.ownerId}
          onClose={() => setTarget(null)}
          onSubmit={async (body) => {
            await assign.mutateAsync({ id: target.id, body });
            onMessage('Lead assigned.');
            setTarget(null);
          }}
        />
      ) : null}
    </Card>
  );
}
