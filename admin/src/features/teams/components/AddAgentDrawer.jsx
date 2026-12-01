import { useState } from 'react';
import ListGroup from 'react-bootstrap/ListGroup';
import { Button, Drawer, EmptyState, ErrorState, LoadingSkeleton, Pagination, SearchBar } from '@/components/ui';
import { useAddTeamMembers, useTeamCandidates } from '@/features/teams/hooks/useTeams';

/** Adds free agents to a team the person leads. Moving someone from another team is an Admin's job. */
export function AddAgentDrawer({ teamId, onClose, onAdded }) {
  const [params, setParams] = useState({ page: 1, limit: 10, search: '' });
  const [error, setError] = useState('');
  const candidates = useTeamCandidates(teamId, params);
  const add = useAddTeamMembers();
  const rows = candidates.data?.data ?? [];

  async function handleAdd(agent) {
    setError('');
    try {
      await add.mutateAsync({ id: teamId, userIds: [agent.id] });
      onAdded(`${agent.name} added to your team.`);
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <Drawer open title="Add agent" onClose={onClose}>
      <div className="crm-stack">
        <p className="crm-small crm-muted crm-flush">Agents who are not in any team. To move someone from another team, ask an Admin.</p>
        <SearchBar ariaLabel="Search agents" placeholder="Search name or email" onSearch={(search) => setParams((p) => ({ ...p, search, page: 1 }))} />
        {error ? (
          <div className="alert alert-danger crm-flush" role="alert">
            {error}
          </div>
        ) : null}
        {candidates.isLoading ? (
          <LoadingSkeleton count={4} label="Loading agents" />
        ) : candidates.isError ? (
          <ErrorState compact onRetry={() => candidates.refetch()} />
        ) : !rows.length ? (
          <EmptyState compact title={params.search ? 'No agent matches your search' : 'No free agents'} />
        ) : (
          <>
            <ListGroup>
              {rows.map((agent) => (
                <ListGroup.Item key={agent.id} className="crm-cluster crm-cluster--between crm-cluster--nowrap">
                  <div>
                    <div className="crm-strong">{agent.name}</div>
                    <div className="crm-small crm-muted">
                      {agent.roleName ?? '—'} · {agent.email}
                    </div>
                  </div>
                  <Button size="sm" variant="primary" aria-label={`Add ${agent.name}`} loading={add.isPending && add.variables?.userIds[0] === agent.id} disabled={add.isPending} onClick={() => handleAdd(agent)}>
                    Add
                  </Button>
                </ListGroup.Item>
              ))}
            </ListGroup>
            <Pagination meta={candidates.data.meta} onPageChange={(page) => setParams((p) => ({ ...p, page }))} />
          </>
        )}
      </div>
    </Drawer>
  );
}
