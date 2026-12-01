import { useState } from 'react';
import Card from 'react-bootstrap/Card';
import Table from 'react-bootstrap/Table';
import { Button, ConfirmDialog, EmptyState, ErrorState, LoadingSkeleton, Pagination, StackedWhen, StatusBadge } from '@/components/ui';
import { useDecideTeamRequest, useTeamRequests } from '@/features/teams/hooks/useTeams';

const STATUS = {
  pending: { label: 'Pending', tone: 'warning' },
  approved: { label: 'Approved', tone: 'success' },
  rejected: { label: 'Rejected', tone: 'danger' },
};

/**
 * New-team requests. With `canDecide` (Admin / Super Admin) every request is listed with Approve and Reject; otherwise
 * the server returns only the person's own.
 */
export function TeamRequests({ canDecide = false, onMessage }) {
  const [page, setPage] = useState(1);
  const [pending, setPending] = useState(null); // { request, verdict }
  const requests = useTeamRequests({ page, limit: 10 });
  const decide = useDecideTeamRequest();
  const rows = requests.data?.data ?? [];

  let body;
  if (requests.isLoading) {
    body = <LoadingSkeleton count={3} label="Loading team requests" />;
  } else if (requests.isError) {
    body = <ErrorState compact onRetry={() => requests.refetch()} />;
  } else if (!rows.length) {
    body = <EmptyState compact title="No team requests" description={canDecide ? 'Requests from team leaders appear here.' : 'Ask for a new team when you need one.'} />;
  } else {
    body = (
      <>
        <div className="table-responsive">
          <Table hover className="crm-table" aria-label="Team requests">
            <thead>
              <tr>
                <th scope="col">Team name</th>
                {canDecide ? <th scope="col">Requested by</th> : null}
                <th scope="col">Requested on</th>
                <th scope="col">Status</th>
                {canDecide ? (
                  <th scope="col" className="crm-end">
                    Actions
                  </th>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>
                    <div className="crm-strong">{r.name}</div>
                    {r.description ? <div className="crm-small crm-muted">{r.description}</div> : null}
                  </td>
                  {canDecide ? <td>{r.requestedBy?.name ?? '—'}</td> : null}
                  <td>
                    <StackedWhen value={r.createdAt} />
                  </td>
                  <td>
                    <div>
                      <StatusBadge tone={STATUS[r.status]?.tone} size="sm" dot={false}>
                        {STATUS[r.status]?.label ?? r.status}
                      </StatusBadge>
                      {r.decisionNote ? <div className="crm-small crm-muted">{r.decisionNote}</div> : null}
                    </div>
                  </td>
                  {canDecide ? (
                    <td className="crm-end">
                      {r.status === 'pending' ? (
                        <div className="crm-cluster crm-cluster--inline">
                          <Button size="sm" variant="primary" onClick={() => setPending({ request: r, verdict: 'approve' })}>
                            Approve
                          </Button>
                          <Button size="sm" variant="danger-outline" onClick={() => setPending({ request: r, verdict: 'reject' })}>
                            Reject
                          </Button>
                        </div>
                      ) : (
                        <span className="crm-small crm-muted">{r.decidedBy?.name ? `By ${r.decidedBy.name}` : '—'}</span>
                      )}
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
        <Pagination meta={requests.data.meta} onPageChange={setPage} className="crm-mt-3" />
      </>
    );
  }

  const approving = pending?.verdict === 'approve';
  return (
    <Card body>
      <h2 className="crm-card-title crm-card-title--spaced">Team requests</h2>
      {body}
      {pending ? (
        <ConfirmDialog
          title={`${approving ? 'Approve' : 'Reject'} ${pending.request.name}?`}
          description={
            approving
              ? `The team is created with ${pending.request.requestedBy?.name ?? 'the requester'} as its manager.`
              : 'No team is created.'
          }
          confirmText={approving ? 'Approve' : 'Reject'}
          danger={!approving}
          onClose={() => setPending(null)}
          onConfirm={async () => {
            await decide.mutateAsync({ id: pending.request.id, verdict: pending.verdict });
            onMessage?.(approving ? 'Team created.' : 'Request rejected.');
          }}
        />
      ) : null}
    </Card>
  );
}
