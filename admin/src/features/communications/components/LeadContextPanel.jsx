import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, ErrorState, LoadingSkeleton, StackedWhen, StatusBadge } from '@/components/ui';
import { leadDetailPath } from '@/constants/routePaths';
import { commKeys } from '@/features/communications/hooks/useCommunications';
import { AssignModal } from '@/features/leads/components/AssignModal';
import { SourceBadge } from '@/features/leads/components/SourceBadge';
import { StageBadge } from '@/features/leads/components/StageBadge';
import { useAssignLead, useLead, useLeadActivities, useUserOptions } from '@/features/leads/hooks/useLeads';
import { useLookups } from '@/features/settings/hooks/useSettings';
import { can } from '@/lib/permissions/can';
import { PURPOSES, TIMELINES, formatBudget, labelOf } from '@/features/leads/leadFormat';
import { useAuthStore } from '@/store/auth.store';

const dash = <span className="crm-muted">—</span>;

// Small line icons (24px grid). Each tile gets its own tint so the panel is quick to scan.
const ICONS = {
  phone: 'M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2Z',
  altPhone: 'M6 3h12v18H6zM11 18h2',
  email: 'M3 6h18v12H3zM3 7l9 7 9-7',
  location: 'M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11ZM12 7.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Z',
  agent: 'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM4 20a8 8 0 0 1 16 0',
  team: 'M9 5a3 3 0 1 0 0 6 3 3 0 0 0 0-6ZM2.5 19a6.5 6.5 0 0 1 13 0M16 6a3 3 0 0 1 0 5.5M18 14a6 6 0 0 1 3.5 5',
  stage: 'M4 18a8 8 0 0 1 16 0M12 18l4-5M7 18h.01M17 18h.01',
  priority: 'M6 21V4M6 5h11l-2 4 2 4H6',
  purpose: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM12 12h.01',
  budget: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM14.5 9.5c-.4-.9-1.4-1.5-2.5-1.5-1.4 0-2.5.8-2.5 2s1.1 1.7 2.5 2 2.5.8 2.5 2-1.1 2-2.5 2c-1.1 0-2.1-.6-2.5-1.5M12 6.5V8M12 16v1.5',
  timeline: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  followUp: 'M12 5a8 8 0 1 0 0 16 8 8 0 0 0 0-16ZM12 9v4l2.5 1.5M4 6l3-3M20 6l-3-3',
  created: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4M8 14h2M12 14h2M8 17h2',
  consent: 'M12 3l8 3v6c0 4.5-3.3 7.8-8 9-4.7-1.2-8-4.5-8-9V6l8-3ZM8.5 12l2.5 2.5 4.5-5',
  source: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM3 12h18M12 3c2.5 2.5 3.5 5.5 3.5 9s-1 6.5-3.5 9c-2.5-2.5-3.5-5.5-3.5-9S9.5 5.5 12 3Z',
};

function Tile({ icon, label, tone, wide, children }) {
  return (
    <div className={`crm-lead-tile${wide ? ' crm-lead-tile--wide' : ''}`} data-tone={tone}>
      <span className="crm-lead-tile__icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d={ICONS[icon]} />
        </svg>
      </span>
      <div className="crm-lead-tile__body">
        <div className="crm-lead-tile__label">{label}</div>
        <div className="crm-lead-tile__value">{children}</div>
      </div>
    </div>
  );
}

const initials = (name = '') =>
  name.trim().split(/s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('') || '?';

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
    <div className="crm-lead-panel">
      <div className="crm-lead-head">
        <span className="crm-lead-head__avatar" aria-hidden="true">
          {initials(l.name)}
        </span>
        <div className="crm-lead-head__main">
          <h2 className="crm-lead-head__name">{l.name}</h2>
          <div className="crm-lead-head__code">{l.leadCode}</div>
          <div className="crm-lead-head__badges">
            <StageBadge stageKey={l.stageKey} category={l.stageCategory} stages={lk.stages} />
            <StatusBadge domain="leadPriority" value={l.priority} />
          </div>
        </div>
        {canAssign ? (
          <Button variant="primary" size="sm" className="crm-lead-head__action" onClick={() => setAssigning(true)}>
            {l.ownerName ? 'Reassign' : 'Assign'}
          </Button>
        ) : null}
      </div>

      <div className="crm-lead-tiles" role="group" aria-label="Lead details">
        <Tile icon="phone" tone="blue" label="Mobile No">{l.phone || dash}</Tile>
        <Tile icon="altPhone" tone="slate" label="Alt. phone">{l.altPhone || dash}</Tile>
        <Tile icon="email" tone="blue" label="Email">{l.email || dash}</Tile>
        <Tile icon="location" tone="amber" label="Location">{[l.location?.locality, l.location?.city].filter(Boolean).join(', ') || dash}</Tile>
        <Tile icon="agent" tone="green" label="Assigned agent">{l.ownerName ?? 'Unassigned'}</Tile>
        <Tile icon="team" tone="amber" label="Team">{l.teamName || dash}</Tile>
        <Tile icon="stage" tone="teal" label="Stage">
          <StageBadge stageKey={l.stageKey} category={l.stageCategory} stages={lk.stages} />
        </Tile>
        <Tile icon="priority" tone="blue" label="Priority">
          <StatusBadge domain="leadPriority" value={l.priority} />
        </Tile>
        <Tile icon="purpose" tone="red" label="Purpose">{l.requirement?.purpose ? labelOf(PURPOSES, l.requirement.purpose) : dash}</Tile>
        <Tile icon="budget" tone="amber" label="Budget">
          {l.requirement?.budgetMinMinor != null || l.requirement?.budgetMaxMinor != null
            ? formatBudget(l.requirement.budgetMinMinor, l.requirement.budgetMaxMinor, lk.currency)
            : dash}
        </Tile>
        <Tile icon="timeline" tone="purple" label="Timeline">{l.requirement?.timeline ? labelOf(TIMELINES, l.requirement.timeline) : dash}</Tile>
        <Tile icon="source" tone="pink" label="Source">
          <SourceBadge lead={l} />
          {l.campaignName ? <div className="crm-small crm-muted">Campaign: {l.campaignName}</div> : null}
        </Tile>
        <Tile icon="followUp" tone="red" label="Next follow-up">
          {l.nextFollowUpAt ? (
            <>
              <StackedWhen value={l.nextFollowUpAt} />
              {l.nextActionTitle ? <div className="crm-small crm-muted">{l.nextActionTitle}</div> : null}
            </>
          ) : (
            'None scheduled'
          )}
        </Tile>
        <Tile icon="created" tone="blue" label="Created">
          {l.createdAt ? <StackedWhen value={l.createdAt} /> : dash}
        </Tile>
        <Tile icon="consent" tone="green" label="Consent" wide>
          WhatsApp: {l.consent?.whatsapp?.status ?? 'unknown'}, Email: {l.consent?.email?.status ?? 'unknown'}
        </Tile>
      </div>

      <Button as={Link} className="crm-lead-open" to={leadDetailPath(l.id)}>
        Open full lead
      </Button>

      <section aria-label="Recent activity">
        <h3 className="crm-lead-section">Recent activity</h3>
        {activities.isLoading ? (
          <LoadingSkeleton count={2} label="Loading activity" />
        ) : (
          <ol className="crm-lead-timeline">
            {(activities.data?.data ?? []).map((a) => (
              <li key={a.id} className="crm-lead-timeline__item">
                <span className="crm-lead-timeline__text">{a.summary}</span>
                <span className="crm-lead-timeline__when">
                  <StackedWhen value={a.occurredAt} />
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>

      {assigning ? <AssignModal title={`Assign ${l.name}`} owners={owners.data?.data ?? []} currentOwnerId={l.ownerId} onClose={() => setAssigning(false)} onSubmit={handleAssign} /> : null}
    </div>
  );
}
