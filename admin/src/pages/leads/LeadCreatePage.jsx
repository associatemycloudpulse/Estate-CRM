import { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ErrorState, LoadingSkeleton, PageHeader } from '@/components/ui';
import { ROUTES, leadDetailPath } from '@/constants/routePaths';
import { LeadForm, leadPayload } from '@/features/leads/components/LeadForm';
import { leadsApi } from '@/features/leads/api/leads.api';
import { useAssignmentOptions, useCreateLead } from '@/features/leads/hooks/useLeads';
import { useLookups } from '@/features/settings/hooks/useSettings';
import { useNotice } from '@/hooks/useNotice';
import { can } from '@/lib/permissions/can';
import { useAuthStore } from '@/store/auth.store';
import { allowNextNavigation } from '@/store/unsaved.store';

/** New lead. The phone is checked for duplicates when the field loses focus; a duplicate warns but never blocks saving. */
export function LeadCreatePage() {
  const navigate = useNavigate();
  const permissions = useAuthStore((s) => s.permissions);
  const canAssign = can(permissions, 'lead:assign');
  const lookups = useLookups({ refetchOnMount: 'always' }); // a freshly opened form never starts from an old source list
  const assignment = useAssignmentOptions(canAssign);
  const createLead = useCreateLead();
  const { show } = useNotice();
  const [duplicate, setDuplicate] = useState(null);
  const lastChecked = useRef('');

  async function checkDuplicate(phone) {
    const value = phone.trim();
    if (value.replace(/\D/g, '').length < 8 || value === lastChecked.current) return;
    lastChecked.current = value;
    try {
      const res = await leadsApi.checkDuplicate({ phone: value });
      setDuplicate(res.data.exists ? res.data : null);
    } catch {
      setDuplicate(null); // the server re-checks on save; this is only an early hint
    }
  }

  async function handleSubmit(values) {
    const res = await createLead.mutateAsync(leadPayload(values, 'create'));
    allowNextNavigation(); // saved: leaving this page now needs no "unsaved changes" question
    const sameNumber = (res.warnings ?? []).map((w) => w.leadCode).join(', ');
    if (sameNumber) show(`Lead created. Another lead has the same phone number (${sameNumber}).`, 'warning');
    else show('Lead created.');
    // Back to the main list; replace takes the finished form out of the history, so Back never opens it again.
    navigate(ROUTES.leads, { replace: true });
  }

  if (lookups.isLoading) return <LoadingSkeleton count={6} label="Loading form" />;
  // Only when there is nothing to show: a failed background refresh must not remove a half-filled form.
  if (lookups.isError && !lookups.data) return <ErrorState onRetry={() => lookups.refetch()} retrying={lookups.isFetching} />;

  const duplicateNotice = duplicate ? (
    <div className="alert alert-warning crm-alert-tight crm-small crm-mt-2 crm-flush" role="status">
      {duplicate.total === 1 ? 'A lead with this number already exists' : `${duplicate.total} leads with this number already exist`}
      {duplicate.matches.length ? (
        <>
          :{' '}
          {duplicate.matches.map((m, i) => (
            <span key={m.id}>
              {i > 0 ? ', ' : ''}
              <Link to={leadDetailPath(m.id)}>{m.leadCode}</Link>
            </span>
          ))}
        </>
      ) : null}
      . You can still save this lead.
    </div>
  ) : null;

  return (
    <div className="crm-stack crm-stack--lg">
      <PageHeader
        title="Create lead"
        subtitle="Add a new enquiry manually. It starts in the first pipeline stage, recorded under your name."
      />
      <LeadForm
        mode="create"
        lookups={lookups.data.data}
        assignment={canAssign ? (assignment.data?.data ?? { teams: [], agents: [] }) : undefined}
        onSubmit={handleSubmit}
        onCancel={() => navigate(ROUTES.leads)}
        onPhoneBlur={checkDuplicate}
        duplicateNotice={duplicateNotice}
        submitText="Create lead"
      />
    </div>
  );
}
