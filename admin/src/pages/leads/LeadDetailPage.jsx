import { useCallback, useRef, useState } from 'react';
import Card from 'react-bootstrap/Card';
import Form from 'react-bootstrap/Form';
import { ArrowLeftRight } from 'react-bootstrap-icons';
import { useParams, useSearchParams } from 'react-router-dom';
import { Button, ErrorState, FormField, LoadingSkeleton, Modal, NoticeBanner, PageHeader, StackedWhen, StatusBadge } from '@/components/ui';
import { LazyMount } from '@/components/ui/LazyMount';
import { ConsentHistoryCard } from '@/features/leads/components/ConsentHistoryCard';
import { MergeHistoryCard } from '@/features/leads/components/MergeHistoryCard';
import { customValueText } from '@/features/leads/components/CustomFieldInputs';
import { LeadScoreCard } from '@/features/automation/components/LeadScoreCard';
import { PropertyMatchesCard } from '@/features/automation/components/PropertyMatchesCard';
import { AssignModal } from '@/features/leads/components/AssignModal';
import { AssignmentHistory } from '@/features/leads/components/AssignmentHistory';
import { MessagePanel } from '@/features/communications/components/MessagePanel';
import { AttachmentsPanel } from '@/features/leads/components/AttachmentsPanel';
import { LeadFollowUps } from '@/features/leads/components/LeadFollowUps';
import { LeadBookings, LeadSiteVisits } from '@/features/leads/components/LeadVisitsAndBookings';
import { ChangeStageModal } from '@/features/leads/components/ChangeStageModal';
import { DuplicatesPanel } from '@/features/leads/components/DuplicatesPanel';
import { LeadForm, leadPayload } from '@/features/leads/components/LeadForm';
import { LeadTimeline, PrivateNotes } from '@/features/leads/components/LeadTimeline';
import { StageHistory } from '@/features/leads/components/StageHistory';
import { SourceBadge } from '@/features/leads/components/SourceBadge';
import { StageBadge } from '@/features/leads/components/StageBadge';
import { TagEditor } from '@/features/leads/components/TagEditor';
import { PROPERTY_TYPES, PURPOSES, TIMELINES, extraSourceDetail, formatArea, formatBudget, labelOf } from '@/features/leads/leadFormat';
import {
  useArchiveLead,
  useAssignLead,
  useChangeLeadPriority,
  useChangeLeadStage,
  useLead,
  useRestoreLead,
  useTagSuggestions,
  useUpdateLead,
  useUpdateLeadConsent,
} from '@/features/leads/hooks/useLeads';
import { useLookups } from '@/features/settings/hooks/useSettings';
import { useNotice } from '@/hooks/useNotice';
import { can } from '@/lib/permissions/can';
import { formatDate, splitDateTime } from '@/lib/utils/format';
import { useAuthStore } from '@/store/auth.store';
import { useLeadAssigner } from '@/lib/permissions/teams';
import './LeadDetailPage.css';

const CONSENT_LABEL = { whatsapp: 'WhatsApp', email: 'Email' };
const CONSENT_TEXT = { granted: 'Consent given', withdrawn: 'Opted out', unknown: 'Not recorded' };
const CONSENT_TONE = { granted: 'success', withdrawn: 'danger', unknown: 'neutral' };
const CONSENT_SOURCES = [
  ['verbal', 'Told us verbally'],
  ['written', 'In writing'],
  ['form', 'Form'],
  ['whatsapp', 'WhatsApp message'],
  ['email', 'Email'],
  ['other', 'Other'],
];

/** Records that the customer agreed to (or opted out of) messages on one channel. Turning it back on after an opt-out needs a reason. */
function ConsentModal({ lead, change, onClose, onSubmit }) {
  const [source, setSource] = useState('verbal');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const label = CONSENT_LABEL[change.channel];
  const granting = change.status === 'granted';
  const reopening = granting && lead.consent?.[change.channel]?.status === 'withdrawn';

  async function handleSubmit() {
    if (reopening && !note.trim()) {
      setError('Say why consent is being turned back on after the customer opted out.');
      return;
    }
    try {
      await onSubmit({ channel: change.channel, status: change.status, source, note: note.trim() || undefined });
    } catch (e) {
      setError(e.message);
    }
  }

  return (
    <Modal
      open
      title={granting ? `Record ${label} consent` : `Opt out of ${label}`}
      description={granting ? `Only record this if the customer agreed to receive ${label} messages.` : `No ${label} messages can be sent to this lead after this.`}
      onClose={onClose}
      onSubmit={handleSubmit}
      submitText={granting ? 'Record consent' : 'Opt out'}
    >
      {error ? (
        <div className="alert alert-danger" role="alert">
          {error}
        </div>
      ) : null}
      <FormField label="How did the customer say so?">
        <Form.Select value={source} onChange={(e) => setSource(e.target.value)}>
          {CONSENT_SOURCES.map(([value, text]) => (
            <option key={value} value={value}>
              {text}
            </option>
          ))}
        </Form.Select>
      </FormField>
      <FormField label="Note" required={reopening} optional={!reopening}>
        <Form.Control as="textarea" rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
      </FormField>
    </Modal>
  );
}

function Field({ label, children }) {
  return (
    <div className="crm-field-row">
      <dt className="crm-small crm-muted crm-normal">{label}</dt>
      <dd className="crm-flush">{children || '—'}</dd>
    </div>
  );
}

/** One requirement: the label above its value. `wide` takes the whole row. */
function ReqItem({ label, wide = false, children }) {
  return (
    <div className={`crm-req__item${wide ? ' crm-req__item--wide' : ''}`}>
      <dt>{label}</dt>
      <dd>{children || '—'}</dd>
    </div>
  );
}

function MetaRow({ label, children, actions }) {
  return (
    <div className="crm-field-row">
      <dt className="crm-small crm-muted crm-normal">{label}</dt>
      <dd className={actions ? 'crm-lead-meta__value' : undefined}>
        {actions ? (
          <>
            <span>{children || '—'}</span>
            {actions}
          </>
        ) : (
          children || '—'
        )}
      </dd>
    </div>
  );
}

function CreatedByRow({ name, createdAt }) {
  const { date, time } = splitDateTime(createdAt);
  return (
    <div className="crm-lead-meta__created">
      <div className="crm-lead-meta__created-side">
        <dt className="crm-small crm-muted crm-normal">Created by</dt>
        <dd className="crm-small crm-muted crm-lead-meta__created-sub">{date || '—'}</dd>
      </div>
      <div className="crm-lead-meta__created-side crm-lead-meta__created-side--end">
        <dd>{name ?? 'System'}</dd>
        <dd className="crm-small crm-muted crm-lead-meta__created-sub">{time || null}</dd>
      </div>
    </div>
  );
}

/**
 * Pins the side column under the header. A column taller than the screen gets a negative `top`, so it moves with the
 * page until its bottom edge reaches the bottom of the screen and then stays there: no inner scrollbar, no jumping.
 */
function useTallSidebarPin() {
  const cleanup = useRef(null);
  return useCallback((el) => {
    cleanup.current?.();
    cleanup.current = null;
    if (!el) return;
    el.style.top = '';
    const base = parseFloat(getComputedStyle(el).top) || 72; // the header offset from the stylesheet
    const gap = 12;
    const apply = () => {
      el.style.top = `${Math.min(base, window.innerHeight - el.offsetHeight - gap)}px`;
    };
    apply();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(apply) : null; // absent in some test environments
    observer?.observe(el);
    window.addEventListener('resize', apply);
    cleanup.current = () => {
      observer?.disconnect();
      window.removeEventListener('resize', apply);
    };
  }, []);
}

/**
 * Everything about one lead on a single screen. Panels appear only when the user holds the matching permission;
 * archived leads are read-only (the API refuses edits too).
 */
export function LeadDetailPage() {
  const { leadId } = useParams();
  const pinSidebar = useTallSidebarPin();
  const permissions = useAuthStore((s) => s.permissions);
  const canUpdate = can(permissions, 'lead:update');
  const canDeleteRecords = can(permissions, 'lead:delete'); // removing notes and files
  const canAssign = can(permissions, 'lead:assign');
  const canArchive = can(permissions, 'lead:archive');

  const lead = useLead(leadId);
  const lookups = useLookups();
  const { owners, mayAssign } = useLeadAssigner();
  const tagSuggestions = useTagSuggestions(canUpdate);
  const updateLead = useUpdateLead();
  const changePriority = useChangeLeadPriority();
  const updateConsent = useUpdateLeadConsent();
  const changeStage = useChangeLeadStage();
  const assignLead = useAssignLead();
  const archive = useArchiveLead();
  const restore = useRestoreLead();

  const [searchParams] = useSearchParams();
  const [mode, setMode] = useState(() => (searchParams.get('edit') === '1' && canUpdate ? 'edit' : 'view')); // 'view' | 'edit'
  const [dialog, setDialog] = useState(null); // 'stage' | 'archive' | 'assign'
  const [consentChange, setConsentChange] = useState(null); // { channel, status } while the consent dialog is open
  const { notice, show, clear } = useNotice();

  if (lead.isLoading || lookups.isLoading) return <LoadingSkeleton count={6} label="Loading lead" />;
  if (lead.isError || (lookups.isError && !lookups.data)) {
    const error = lead.error ?? lookups.error;
    return (
      <ErrorState
        kind={error?.status === 403 ? 'forbidden' : 'error'}
        title={error?.status === 404 ? 'Lead not available' : undefined}
        description={error?.status === 404 ? 'This lead is not assigned to you, or it has been removed. Leads you own or that are shared with you appear in your Leads list; ask your manager if you need access.' : undefined}
        onRetry={
          error?.status === 404
            ? undefined
            : () => {
                lead.refetch();
                lookups.refetch();
              }
        }
      />
    );
  }

  const l = lead.data.data;
  const lk = lookups.data.data;
  const archived = Boolean(l.archivedAt);
  const lostReason = lk.lostReasons.find((r) => r.key === l.lostReasonKey)?.label ?? l.lostReasonKey;

  async function handleEdit(values) {
    const res = await updateLead.mutateAsync({ id: l.id, body: leadPayload(values, 'edit') });
    setMode('view');
    show(res.warnings?.length ? 'Lead updated. Another lead has the same phone number.' : 'Lead updated.');
  }

  async function handleStage(body) {
    await changeStage.mutateAsync({ id: l.id, body });
    setDialog(null);
    show('Stage updated.');
  }

  async function handleAssign(body) {
    await assignLead.mutateAsync({ id: l.id, body });
    setDialog(null);
    show('Lead assigned.');
  }

  async function handleArchive() {
    try {
      if (archived) await restore.mutateAsync(l.id);
      else await archive.mutateAsync(l.id);
      show(archived ? 'Lead restored.' : 'Lead archived.');
    } catch (error) {
      show(error.message, 'danger');
    }
    setDialog(null);
  }

  async function handleConsent(body) {
    await updateConsent.mutateAsync({ id: l.id, body });
    setConsentChange(null);
    show('Consent updated.');
  }

  async function handleTags(tags) {
    await updateLead.mutateAsync({ id: l.id, body: { tags } });
  }

  async function handlePriority(priority) {
    if (priority === l.priority) return;
    try {
      await changePriority.mutateAsync({ id: l.id, priority });
      show('Lead temperature updated.');
    } catch (error) {
      show(error.message, 'danger');
    }
  }

  return (
    <div className="crm-stack crm-stack--lg">
      <PageHeader
        title={l.name}
        subtitle={`${l.leadCode} · created ${formatDate(l.createdAt)}`}
        titleExtra={
          <>
            <StageBadge stageKey={l.stageKey} category={l.stageCategory} stages={lk.stages} size="md" />
            <StatusBadge domain="leadPriority" value={l.priority} />
            {archived ? (
              <StatusBadge tone="neutral" dot={false}>
                Archived
              </StatusBadge>
            ) : null}
          </>
        }
        actions={
          <>
            {canUpdate && !archived && mode === 'view' ? (
              <Button onClick={() => setMode('edit')}>Edit</Button>
            ) : null}
            {canArchive ? (
              <Button variant={archived ? 'default' : 'danger-outline'} onClick={() => setDialog('archive')}>
                {archived ? 'Restore' : 'Archive'}
              </Button>
            ) : null}
          </>
        }
      />
      <NoticeBanner notice={notice} onClose={clear} />

      {mode === 'edit' ? (
        <Card body>
          <LeadForm mode="edit" lead={l} lookups={lk} onSubmit={handleEdit} onCancel={() => setMode('view')} submitText="Save changes" />
        </Card>
      ) : (
        <div className="crm-grid crm-grid--lg crm-lead-detail">
          <div className="crm-col-lg-8 crm-stack crm-stack--lg crm-lead-detail__main">
            <DuplicatesPanel
              lead={l}
              stages={lk.stages}
              canUpdate={canUpdate}
              canMerge={can(permissions, 'lead:merge')}
              onMessage={show}
            />
            <Card body>
              <h2 className="crm-card-title crm-card-title--spaced">Contact</h2>
              <dl className="crm-fields crm-flush">
                <Field label="Phone">{l.phone}</Field>
                <Field label="Alternate phone">{l.altPhone}</Field>
                <Field label="Email">{l.email}</Field>
                <Field label="City">{l.location.city}</Field>
                <Field label="Locality">{l.location.locality}</Field>
                {l.contactMasked ? (
                  <div className="crm-col-12 crm-small crm-muted">Some contact details are hidden for your role.</div>
                ) : null}
              </dl>
            </Card>
            <Card body className="crm-req-card">
              <h2 className="crm-card-title crm-card-title--spaced">Requirement</h2>
              {/* Short facts in even tiles; the list and the free text, which can be long, get full-width blocks. */}
              <dl className="crm-req">
                <ReqItem label="Purpose">{l.requirement.purpose ? labelOf(PURPOSES, l.requirement.purpose) : null}</ReqItem>
                <ReqItem label="Property type">{(l.requirement.propertyTypes ?? []).map((t) => labelOf(PROPERTY_TYPES, t)).join(', ')}</ReqItem>
                <ReqItem label="Configuration">{l.requirement.configuration ?? (l.requirement.bedrooms != null ? `${l.requirement.bedrooms} BHK` : null)}</ReqItem>
                <ReqItem label="Budget">{formatBudget(l.requirement.budgetMinMinor, l.requirement.budgetMaxMinor, lk.currency)}</ReqItem>
                <ReqItem label="Preferred area">
                  {l.requirement.minAreaSqFt != null || l.requirement.maxAreaSqFt != null
                    ? formatArea(l.requirement.minAreaSqFt, l.requirement.maxAreaSqFt)
                    : null}
                </ReqItem>
                <ReqItem label="Timeline">{l.requirement.timeline ? labelOf(TIMELINES, l.requirement.timeline) : null}</ReqItem>
                <ReqItem label="Preferred location" wide>
                  {l.location.preferredLocations?.length ? (
                    <ul className="crm-req__chips">
                      {l.location.preferredLocations.map((place) => (
                        <li key={place}>{place}</li>
                      ))}
                    </ul>
                  ) : null}
                </ReqItem>
                <ReqItem label="Additional requirements" wide>
                  {l.requirement.notes}
                </ReqItem>
              </dl>
            </Card>
            {can(permissions, 'followup:view') ? (
              <LazyMount fallback={<LoadingSkeleton count={2} label="Loading follow-ups" />}>
                <Card body>
                  <h2 className="crm-card-title crm-card-title--spaced">Follow-ups</h2>
                  <LeadFollowUps
                    lead={l}
                    canManage={can(permissions, 'followup:manage')}
                    onMessage={show}
                  />
                </Card>
              </LazyMount>
            ) : null}
            {can(permissions, 'sitevisit:view') ? (
              <LazyMount fallback={<LoadingSkeleton count={2} label="Loading site visits" />}>
                <Card body>
                  <h2 className="crm-card-title crm-card-title--spaced">Site visits</h2>
                  <LeadSiteVisits
                    lead={l}
                    canManage={can(permissions, 'sitevisit:manage')}
                    owners={canAssign ? owners : undefined}
                    onMessage={show}
                  />
                </Card>
              </LazyMount>
            ) : null}
            {can(permissions, 'booking:view') ? (
              <LazyMount fallback={<LoadingSkeleton count={2} label="Loading bookings" />}>
                <Card body>
                  <h2 className="crm-card-title crm-card-title--spaced">Bookings</h2>
                  <LeadBookings leadId={l.id} currency={lk.currency} />
                </Card>
              </LazyMount>
            ) : null}
            {can(permissions, 'communication:view') ? (
              <LazyMount fallback={<LoadingSkeleton count={2} label="Loading messages" />}>
                <Card body>
                  <h2 className="crm-card-title crm-card-title--spaced">Communication history</h2>
                  <MessagePanel leadId={l.id} canSend={can(permissions, 'communication:send')} readOnly={archived} onMessage={show} />
                </Card>
              </LazyMount>
            ) : null}
            <LazyMount fallback={<LoadingSkeleton count={2} label="Loading documents" />}>
              <Card body>
                <h2 className="crm-card-title crm-card-title--spaced">Documents</h2>
                <AttachmentsPanel leadId={l.id} canUpload={canUpdate} canAssign={canAssign} canDelete={canDeleteRecords} readOnly={archived} />
              </Card>
            </LazyMount>
            <LazyMount fallback={<LoadingSkeleton count={2} label="Loading stage history" />}>
              <Card body>
                <h2 className="crm-card-title crm-card-title--spaced">Stage history</h2>
                <StageHistory leadId={l.id} />
              </Card>
            </LazyMount>
            {(lk.customFields ?? []).length ? (
              <Card body>
                <h2 className="crm-card-title crm-card-title--spaced">Additional details</h2>
                <dl className="crm-fields crm-flush">
                  {lk.customFields.map((f) => (
                    <Field key={f.key} label={f.label}>{customValueText(f, l.customFields?.[f.key])}</Field>
                  ))}
                </dl>
              </Card>
            ) : null}
            {can(permissions, 'property:view') && !archived && l.stageCategory === 'open' ? (
              <LazyMount fallback={<LoadingSkeleton count={2} label="Loading matches" />}>
                <PropertyMatchesCard leadId={l.id} currency={lk.currency} />
              </LazyMount>
            ) : null}
            <LazyMount fallback={<LoadingSkeleton count={2} label="Loading activity" />}>
              <Card body>
                <h2 className="crm-card-title crm-card-title--spaced">Activity timeline</h2>
                <LeadTimeline leadId={l.id} canAddNotes={canUpdate} canDeleteNotes={canDeleteRecords} readOnly={archived} />
              </Card>
            </LazyMount>
            <LazyMount fallback={<LoadingSkeleton count={2} label="Loading notes" />}>
              <Card body>
                <h2 className="crm-card-title crm-card-title--spaced">Internal private notes</h2>
                <PrivateNotes leadId={l.id} canAddNotes={canUpdate} canDeleteNotes={canDeleteRecords} readOnly={archived} />
              </Card>
            </LazyMount>
          </div>

          <div ref={pinSidebar} className="crm-col-lg-4 crm-stack crm-stack--lg crm-lead-detail__aside">
            <Card body>
              <h2 className="crm-card-title crm-card-title--spaced">Status and lead temperature</h2>
              <dl className="crm-lead-meta">
                <MetaRow
                  label="Stage"
                  actions={
                    canUpdate && !archived && mode === 'view' ? (
                      <Button size="sm" onClick={() => setDialog('stage')}>
                        Change stage
                      </Button>
                    ) : null
                  }
                >
                  <StageBadge stageKey={l.stageKey} category={l.stageCategory} stages={lk.stages} />
                </MetaRow>
                <MetaRow
                  label="Lead temperature"
                  actions={
                    canUpdate && !archived ? (
                      <Form.Select
                        size="sm"
                        className="crm-lead-meta__priority"
                        aria-label="Change lead temperature"
                        value={l.priority}
                        disabled={changePriority.isPending}
                        onChange={(e) => handlePriority(e.target.value)}
                      >
                        <option value="hot">Hot</option>
                        <option value="warm">Warm</option>
                        <option value="cold">Cold</option>
                        <option value="not_assessed">Not assessed</option>
                      </Form.Select>
                    ) : null
                  }
                >
                  <StatusBadge domain="leadPriority" value={l.priority} />
                </MetaRow>
                <MetaRow label="In this stage since">
                  <StackedWhen value={l.stageEnteredAt} />
                </MetaRow>
                {l.stageCategory === 'lost' ? (
                  <MetaRow label="Lost reason">
                    {lostReason}
                    {l.lostNote ? ` — ${l.lostNote}` : ''}
                  </MetaRow>
                ) : null}
              </dl>
            </Card>
            <LazyMount fallback={<LoadingSkeleton count={2} label="Loading score" />}>
              <LeadScoreCard leadId={l.id} />
            <ConsentHistoryCard leadId={l.id} />
            <MergeHistoryCard leadId={l.id} />
            </LazyMount>
            <Card body>
              <div className="crm-lead-owner__head">
                <h2 className="crm-card-title">Ownership</h2>
                {!archived && mayAssign(l) ? (
                  <Button size="sm" variant="primary" icon={<ArrowLeftRight aria-hidden />} onClick={() => setDialog('assign')}>
                    {l.ownerId ? 'Reassign' : 'Assign'}
                  </Button>
                ) : null}
              </div>
              <dl className="crm-lead-meta">
                <MetaRow label="Assigned agent">
                  {l.ownerName ?? 'Unassigned'}
                </MetaRow>
                <MetaRow label="Team">
                  {l.teamName}
                </MetaRow>
                <MetaRow label="Assigned on">
                  <StackedWhen value={l.assignedAt} />
                </MetaRow>
                <CreatedByRow name={l.createdByName} createdAt={l.createdAt} />
                <MetaRow label="Lead source">
                  <div className="crm-lead-meta__source">
                    <SourceBadge lead={l} />
                    {extraSourceDetail(l) ? <span className="crm-small crm-muted">{extraSourceDetail(l)}</span> : null}
                    {l.campaignName ? <span className="crm-small crm-muted">Campaign: {l.campaignName}</span> : null}
                  </div>
                </MetaRow>
              </dl>
            </Card>
            <Card body>
              <h2 className="crm-card-title crm-card-title--spaced">Communication consent</h2>
              <dl className="crm-lead-meta">
                {['whatsapp', 'email'].map((channel) => {
                  const consent = l.consent?.[channel];
                  const status = consent?.status ?? 'unknown';
                  return (
                    <MetaRow
                      key={channel}
                      label={CONSENT_LABEL[channel]}
                      actions={
                        canUpdate && !archived ? (
                          <Button size="sm" onClick={() => setConsentChange({ channel, status: status === 'granted' ? 'withdrawn' : 'granted' })}>
                            {status === 'granted' ? 'Opt out' : 'Give consent'}
                          </Button>
                        ) : null
                      }
                    >
                      <span className="crm-lead-meta__consent-value">
                        <StatusBadge tone={CONSENT_TONE[status]} dot={false}>
                          {CONSENT_TEXT[status]}
                        </StatusBadge>
                        <StackedWhen value={consent?.updatedAt} />
                      </span>
                    </MetaRow>
                  );
                })}
              </dl>
            </Card>
            <Card body>
              <h2 className="crm-card-title crm-card-title--spaced">Tags</h2>
              <TagEditor
                tags={l.tags}
                suggestions={tagSuggestions.data?.data ?? []}
                editable={canUpdate && !archived}
                onChange={handleTags}
              />
            </Card>
            <LazyMount fallback={<LoadingSkeleton count={2} label="Loading assignment history" />}>
              <Card body>
                <h2 className="crm-card-title crm-card-title--spaced">Assignment history</h2>
                <AssignmentHistory leadId={l.id} />
              </Card>
            </LazyMount>
          </div>
        </div>
      )}

      {dialog === 'stage' ? <ChangeStageModal lead={l} lookups={lk} onClose={() => setDialog(null)} onSubmit={handleStage} /> : null}
      {dialog === 'assign' ? (
        <AssignModal
          title={l.ownerId ? `Reassign ${l.name}` : `Assign ${l.name}`}
          owners={owners}
          currentOwnerId={l.ownerId}
          onClose={() => setDialog(null)}
          onSubmit={handleAssign}
        />
      ) : null}
      {consentChange ? <ConsentModal lead={l} change={consentChange} onClose={() => setConsentChange(null)} onSubmit={handleConsent} /> : null}
      {dialog === 'archive' ? (
        <Modal
          open
          title={archived ? `Restore ${l.name}?` : `Archive ${l.name}?`}
          description={
            archived
              ? 'The lead returns to the active list.'
              : 'Archived leads are hidden from the active list and become read-only. History is kept and you can restore the lead later.'
          }
          onClose={() => setDialog(null)}
          onSubmit={handleArchive}
          submitText={archived ? 'Restore' : 'Archive'}
        />
      ) : null}
    </div>
  );
}
