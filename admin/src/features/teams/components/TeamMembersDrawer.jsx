import { useState } from 'react';
import Form from 'react-bootstrap/Form';
import ListGroup from 'react-bootstrap/ListGroup';
import { Button, Drawer, EmptyState, ErrorState, LoadingSkeleton, StatusBadge } from '@/components/ui';
import { useAddTeamMembers, useRemoveTeamMember, useTeam } from '@/features/teams/hooks/useTeams';
import { useUsers } from '@/features/users/hooks/useUsers';

/** Lists a team's members and lets a manager add (from the company's users) or remove them. */
export function TeamMembersDrawer({ teamId, canManage, onClose }) {
  const team = useTeam(teamId);
  const candidates = useUsers({ limit: 100, status: 'active', sort: 'name' }, { enabled: canManage });
  const add = useAddTeamMembers();
  const remove = useRemoveTeamMember();
  const [selected, setSelected] = useState('');
  const [error, setError] = useState('');

  const t = team.data?.data;
  const memberIds = new Set((t?.members ?? []).map((m) => m.id));
  const addable = (candidates.data?.data ?? []).filter((u) => !memberIds.has(u.id));

  async function run(action) {
    setError('');
    try {
      await action();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <Drawer open title={t ? `${t.name} members` : 'Team members'} onClose={onClose}>
      {team.isLoading ? (
        <LoadingSkeleton count={4} label="Loading team" />
      ) : team.isError ? (
        <ErrorState compact onRetry={() => team.refetch()} />
      ) : (
        <div className="crm-stack">
          {error ? (
            <div className="alert alert-danger crm-flush" role="alert">
              {error}
            </div>
          ) : null}

          {canManage ? (
            <div className="crm-cluster crm-cluster--nowrap">
              <Form.Select aria-label="Add a member" value={selected} onChange={(e) => setSelected(e.target.value)}>
                <option value="">Add a member…</option>
                {addable.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                    {u.teamName ? ` (in ${u.teamName})` : ''}
                  </option>
                ))}
              </Form.Select>
              <Button
                variant="primary"
                disabled={!selected}
                loading={add.isPending}
                onClick={() =>
                  run(async () => {
                    await add.mutateAsync({ id: teamId, userIds: [selected] });
                    setSelected('');
                  })
                }
              >
                Add
              </Button>
            </div>
          ) : null}

          {t.members.length === 0 ? (
            <EmptyState compact title="No members yet" description="Add users to this team above." />
          ) : (
            <ListGroup>
              {t.members.map((m) => (
                <ListGroup.Item key={m.id} className="crm-cluster crm-cluster--between crm-cluster--nowrap">
                  <div>
                    <div className="crm-strong">{m.name}</div>
                    <div className="crm-small crm-muted">
                      {m.roleName ?? '—'} · {m.email}
                    </div>
                  </div>
                  <div className="crm-cluster crm-cluster--nowrap">
                    <StatusBadge domain="user" value={m.status} size="sm" />
                    {canManage ? (
                      <Button
                        size="sm"
                        variant="danger-outline"
                        loading={remove.isPending && remove.variables?.userId === m.id}
                        onClick={() => run(() => remove.mutateAsync({ id: teamId, userId: m.id }))}
                      >
                        Remove
                      </Button>
                    ) : null}
                  </div>
                </ListGroup.Item>
              ))}
            </ListGroup>
          )}
        </div>
      )}
    </Drawer>
  );
}
