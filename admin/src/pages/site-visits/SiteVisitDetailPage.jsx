import Card from 'react-bootstrap/Card';
import { ProjectDocuments } from '@/features/media/components/ProjectDocuments';
import { Link, useParams } from 'react-router-dom';
import { Buildings, CalendarEvent, GeoAlt, Person } from 'react-bootstrap-icons';
import { Button, ErrorState, LoadingSkeleton, NoticeBanner, PageHeader, StatusBadge } from '@/components/ui';
import { leadDetailPath, projectDetailPath, propertyDetailPath } from '@/constants/routePaths';
import { useUserOptions } from '@/features/leads/hooks/useLeads';
import { useVisitDialogs } from '@/features/site-visits/components/useVisitDialogs';
import { useVisit, useVisitHistory } from '@/features/site-visits/hooks/useSiteVisits';
import { EVENT_LABEL, INTEREST_LABEL, isActiveVisit, purposeLabel } from '@/features/site-visits/visitFormat';
import { useNotice } from '@/hooks/useNotice';
import { can } from '@/lib/permissions/can';
import { formatDate } from '@/lib/utils/format';
import { useAuthStore } from '@/store/auth.store';
import './SiteVisitDetailPage.css';

/** One label and value. Side by side in a plain list, stacked inside a Visit card group (see the CSS). */
function Field({ label, children }) {
  return (
    <div className="crm-field-row">
      <dt className="crm-small crm-muted crm-normal">{label}</dt>
      <dd className="crm-flush crm-visit-value">{children || '—'}</dd>
    </div>
  );
}

/** A titled block of related facts inside the Visit card. */
function Group({ icon: Icon, title, children }) {
  return (
    <section className="crm-visit-group">
      <h3 className="crm-visit-group__title">
        <Icon aria-hidden /> {title}
      </h3>
      <dl className="crm-visit-group__list">{children}</dl>
    </section>
  );
}

function History({ id }) {
  const history = useVisitHistory(id);
  if (history.isLoading) return <LoadingSkeleton count={3} label="Loading history" />;
  if (history.isError) return <ErrorState compact onRetry={() => history.refetch()} />;
  return (
    <ol className="crm-visit-history" aria-label="Visit history">
      {history.data.data.map((e, i) => (
        <li key={`${e.kind}-${e.at}-${i}`} className="crm-visit-history__item">
          <div className="crm-visit-history__head">
            <span className="crm-strong">{EVENT_LABEL[e.kind] ?? e.kind}</span>
            <span className="crm-small crm-muted">{formatDate(e.at)}</span>
          </div>
          {e.detail ? <div className="crm-visit-history__detail">{e.detail}</div> : null}
          {e.byName ? <div className="crm-small crm-muted">by {e.byName}</div> : null}
        </li>
      ))}
    </ol>
  );
}

/**
 * One site visit: where, when, who, the feedback it produced, and everything that ever happened to it.
 * Cancelled and completed visits stay readable; only notes (and, for completed visits, feedback) can still change.
 */
export function SiteVisitDetailPage() {
  const { visitId } = useParams();
  const permissions = useAuthStore((s) => s.permissions);
  const canManage = can(permissions, 'sitevisit:manage');
  const canAssign = can(permissions, 'lead:assign');
  const visit = useVisit(visitId);
  const owners = useUserOptions(canAssign);
  const { notice, show, clear } = useNotice();
  const { open, dialogs } = useVisitDialogs({ owners: canAssign ? (owners.data?.data ?? []) : undefined, onMessage: show });

  if (visit.isLoading) return <LoadingSkeleton count={6} label="Loading visit" />;
  if (visit.isError) {
    const notFound = visit.error?.status === 404;
    return (
      <ErrorState
        kind={visit.error?.status === 403 ? 'forbidden' : 'error'}
        title={notFound ? 'Visit not found' : undefined}
        description={notFound ? 'This visit does not exist or you do not have access to it.' : undefined}
        onRetry={notFound ? undefined : () => visit.refetch()}
      />
    );
  }

  const v = visit.data.data;
  const active = isActiveVisit(v);
  const started = new Date(v.scheduledAt) <= new Date();
  const unit = v.unitNumber ? `Unit ${v.unitNumber}` : v.propertyTitle;

  return (
    <div className="crm-stack crm-stack--lg">
      <PageHeader
        title={v.visitCode}
        subtitle={`${v.leadName ?? 'Lead'} · ${formatDate(v.scheduledAt)}`}
        titleExtra={<StatusBadge domain="siteVisit" value={v.status} />}
        actions={
          <>
            {/* Stepping back sits apart on the left; the main step is last, at the right edge. */}
            {canManage && active ? (
              <>
                <Button variant="danger-outline" onClick={() => open('cancel', v)}>
                  Cancel
                </Button>
                {started ? <Button onClick={() => open('no-show', v)}>No-show</Button> : null}
                <span className="crm-visit-actions__divider" aria-hidden />
              </>
            ) : null}
            {canManage ? <Button onClick={() => open('edit', v)}>Edit details</Button> : null}
            {canManage && active ? (
              <>
                <Button onClick={() => open('reschedule', v)}>Reschedule</Button>
                {v.status === 'scheduled' ? <Button onClick={() => open('confirm', v)}>Confirm</Button> : null}
                <Button variant="primary" onClick={() => open('complete', v)}>
                  Complete
                </Button>
              </>
            ) : null}
          </>
        }
      />
      <NoticeBanner notice={notice} onClose={clear} />

      {v.status === 'cancelled' ? (
        <div className="alert alert-secondary crm-flush" role="status">
          This visit was cancelled{v.cancelReason ? `: ${v.cancelReason}` : ''}. Its history is kept below.
        </div>
      ) : null}
      {v.status === 'no_show' ? (
        <div className="alert alert-warning crm-flush" role="status">
          The customer did not attend this visit.
        </div>
      ) : null}

      <div className="crm-grid crm-grid--lg">
        <div className="crm-col-lg-7 crm-stack crm-stack--lg">
          <Card body className="crm-stack">
            <h2 className="crm-card-title">Visit</h2>
            <div className="crm-visit-when">
              <span className="crm-visit-when__icon" aria-hidden>
                <CalendarEvent />
              </span>
              <div className="crm-min-0">
                <div className="crm-small crm-muted">Date and time</div>
                <div className="crm-visit-when__value">{formatDate(v.scheduledAt)}</div>
              </div>
              <span className="crm-visit-when__duration">{v.durationMinutes} minutes</span>
            </div>
            <div className="crm-visit-groups">
              <Group icon={Person} title="Customer">
                <Field label="Lead / customer">
                  <Link to={leadDetailPath(v.leadId)}>{v.leadName}</Link>
                  {v.leadCode ? <div className="crm-small crm-muted">{v.leadCode}</div> : null}
                </Field>
                <Field label="Customer contact">
                  {v.contactName}
                  {v.contactPhone ? <div className="crm-small crm-muted">{v.contactPhone}</div> : null}
                </Field>
              </Group>
              <Group icon={Buildings} title="Property">
                <Field label="Project">
                  {v.projectId && can(permissions, 'project:view') ? <Link to={projectDetailPath(v.projectId)}>{v.projectName}</Link> : v.projectName}
                </Field>
                <Field label="Property / unit">
                  {v.propertyId && can(permissions, 'property:view') ? <Link to={propertyDetailPath(v.propertyId)}>{unit}</Link> : unit}
                </Field>
              </Group>
              <Group icon={GeoAlt} title="Arrangement">
                <Field label="Meeting point">{v.meetingPoint}</Field>
                <Field label="Assigned agent">{v.agentName}</Field>
                <Field label="Purpose">{purposeLabel(v.purpose)}</Field>
              </Group>
            </div>
            <div className="crm-visit-notes">
              <div className="crm-small crm-muted">Notes</div>
              <div className="crm-visit-value">{v.notes || '—'}</div>
            </div>
          </Card>

          {v.status === 'completed' ? (
            <Card body className="crm-stack">
              <div className="crm-cluster crm-cluster--between crm-cluster--nowrap">
                <h2 className="crm-card-title">Visit feedback</h2>
                {canManage ? (
                  <Button size="sm" onClick={() => open('feedback', v)}>
                    Edit feedback
                  </Button>
                ) : null}
              </div>
              <dl className="crm-fields crm-flush">
                <Field label="Interest level">{INTEREST_LABEL[v.outcome?.interestLevel] ?? v.outcome?.interestLevel}</Field>
                <Field label="Attendees">{v.outcome?.attendees != null ? String(v.outcome.attendees) : null}</Field>
                <div className="crm-col-12">
                  <dt className="crm-small crm-muted crm-normal">Customer feedback</dt>
                  <dd className="crm-flush crm-visit-value">{v.outcome?.feedback || '—'}</dd>
                </div>
                <div className="crm-col-12">
                  <dt className="crm-small crm-muted crm-normal">Objections</dt>
                  <dd className="crm-flush crm-visit-value">{v.outcome?.objections || '—'}</dd>
                </div>
                <div className="crm-col-12">
                  <dt className="crm-small crm-muted crm-normal">Next action</dt>
                  <dd className="crm-flush crm-visit-value">{v.outcome?.nextStep || '—'}</dd>
                </div>
              </dl>
            </Card>
          ) : null}
        </div>

        <div className="crm-col-lg-5 crm-stack crm-stack--lg">
          <Card body className="crm-stack">
            <h2 className="crm-card-title">Files</h2>
            <ProjectDocuments projectId={v.id} kind="attachment" owner="site-visits" canManage={canManage} />
          </Card>
          <Card body className="crm-stack">
            <h2 className="crm-card-title">History</h2>
            <History id={v.id} />
          </Card>
        </div>
      </div>
      {dialogs}
    </div>
  );
}
