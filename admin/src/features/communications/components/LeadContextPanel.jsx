import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, ErrorState, LoadingSkeleton, StatusBadge } from '@/components/ui';
import { leadDetailPath } from '@/constants/routePaths';
import { commKeys } from '@/features/communications/hooks/useCommunications';
import { AssignModal } from '@/features/leads/components/AssignModal';
import { SourceBadge } from '@/features/leads/components/SourceBadge';
import { StageBadge } from '@/features/leads/components/StageBadge';
import { useAssignLead, useLead, useLeadActivities, useUserOptions } from '@/features/leads/hooks/useLeads';
import { useLookups } from '@/features/settings/hooks/useSettings';
import { can } from '@/lib/permissions/can';
import { PURPOSES, TIMELINES, formatBudget, labelOf } from '@/features/leads/leadFormat';
import { formatDate } from '@/lib/utils/format';
import { useAuthStore } from '@/store/auth.store';

const Row = ({ label, children }) => (
  <tr>
    <th scope="row">{label}</th>
    <td>{children}</td>
  </tr>
);
const dash = <span className="crm-muted">—</span>;

/** Right panel: who the customer is and where the lead stands, so an agent can reply without leaving the inbox. */
export function LeadContextPanel({ leadId, onMessage }) {
  const permissions = useAuthStore((s) => s.permissions);
  const lead = useLead(leadId);
  const lookups = useLookups();
  const activities = useLeadActivities(leadId, { page: 1, limit: 6 });
  const canAssign = can(permissions, 'lead:assign');
  const owners = useUserOptions(canAssign);
  const assign = useAssignLead();
  const qc = useQueryClient();
  const [assigning, setAssigning] = useState(false);

  if (lead.isLoading) return <LoadingSkeleton count={3} label="Loading lead" />;
  if (lead.isError) return <ErrorState compact onRetry={() => lead.refetch()} />;
  const l = lead.data.data;
  const lk = lookups.data?.data ?? {};

  async function handleAssign(body) {
    await assign.mutateAsync({ id: l.id, body });
    await qc.invalidateQueries({ queryKey: commKeys.all }); // the inbox shows the owner too
    setAssigning(false);
    onMessage?.('Conversation assigned.');
  }

  return (
    <div className="crm-stack crm-stack--sm">
      <div>
        <h2 className="crm-card-title crm-flush">{l.name}</h2>
        <div className="crm-small crm-muted">{l.leadCode}</div>
      </div>
      <table className="crm-inbox__table" aria-label="Lead details">
        <tbody>
          <Row label="Phone">{l.phone || dash}</Row>
          <Row label="Alt. phone">{l.altPhone || dash}</Row>
          <Row label="Email">{l.email || dash}</Row>
          <Row label="Location">{[l.location?.locality, l.location?.city].filter(Boolean).join(', ') || dash}</Row>
          <Row label="Assigned agent">
            <span className="crm-inbox__owner">
              <span>{l.ownerName ?? 'Unassigned'}</span>
              {canAssign ? (
                <Button size="sm" onClick={() => setAssigning(true)}>
                  {l.ownerName ? 'Reassign' : 'Assign'}
                </Button>
              ) : null}
            </span>
          </Row>
          <Row label="Team">{l.teamName || dash}</Row>
          <Row label="Stage">
            <StageBadge stageKey={l.stageKey} category={l.stageCategory} stages={lk.stages} />
          </Row>
          <Row label="Priority">
            <StatusBadge domain="leadPriority" value={l.priority} />
          </Row>
          <Row label="Purpose">{l.requirement?.purpose ? labelOf(PURPOSES, l.requirement.purpose) : dash}</Row>
          <Row label="Budget">
            {l.requirement?.budgetMinMinor != null || l.requirement?.budgetMaxMinor != null
              ? formatBudget(l.requirement.budgetMinMinor, l.requirement.budgetMaxMinor, lk.currency)
              : dash}
          </Row>
          <Row label="Timeline">{l.requirement?.timeline ? labelOf(TIMELINES, l.requirement.timeline) : dash}</Row>
          <Row label="Next follow-up">{l.nextFollowUpAt ? `${formatDate(l.nextFollowUpAt)}${l.nextActionTitle ? ` · ${l.nextActionTitle}` : ''}` : 'None scheduled'}</Row>
          <Row label="Source">
            <SourceBadge lead={l} />
            {l.campaignName ? <div className="crm-small crm-muted">Campaign: {l.campaignName}</div> : null}
          </Row>
          <Row label="Created">{l.createdAt ? formatDate(l.createdAt) : dash}</Row>
          <Row label="Consent">
            <div>WhatsApp: {l.consent?.whatsapp?.status ?? 'unknown'}</div>
            <div>Email: {l.consent?.email?.status ?? 'unknown'}</div>
          </Row>
        </tbody>
      </table>
      <Button as={Link} size="sm" to={leadDetailPath(l.id)}>
        Open full lead
      </Button>

      <div>
        <h3 className="crm-inbox__subhead">Recent activity</h3>
        {activities.isLoading ? (
          <LoadingSkeleton count={2} label="Loading activity" />
        ) : (
          <table className="crm-inbox__table crm-inbox__table--activity" aria-label="Recent activity">
            <thead>
              <tr>
                <th scope="col">Activity</th>
                <th scope="col">When</th>
              </tr>
            </thead>
            <tbody>
              {(activities.data?.data ?? []).map((a) => (
                <tr key={a.id}>
                  <td>{a.summary}</td>
                  <td className="crm-inbox__when">{formatDate(a.occurredAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {assigning ? <AssignModal title={`Assign ${l.name}`} owners={owners.data?.data ?? []} currentOwnerId={l.ownerId} onClose={() => setAssigning(false)} onSubmit={handleAssign} /> : null}
    </div>
  );
}
