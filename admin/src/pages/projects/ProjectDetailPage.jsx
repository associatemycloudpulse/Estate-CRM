import { useState } from 'react';
import Card from 'react-bootstrap/Card';
import { Link, useParams } from 'react-router-dom';
import { PlusLg } from 'react-bootstrap-icons';
import { Button, EmptyState, ErrorState, LoadingSkeleton, Modal, NoticeBanner, PageHeader, Pagination, StatusBadge } from '@/components/ui';
import { ROUTES } from '@/constants/routePaths';
import { PhotoGallery } from '@/features/media/components/PhotoGallery';
import { ProjectDocuments } from '@/features/media/components/ProjectDocuments';
import { useUserOptions } from '@/features/leads/hooks/useLeads';
import { ProjectFormModal, projectStatusLabel, projectTypeLabel } from '@/features/projects/components/ProjectFormModal';
import { UnitStats } from '@/features/projects/components/UnitStats';
import { useArchiveProject, useProject, useRestoreProject, useUpdateProject } from '@/features/projects/hooks/useProjects';
import { PropertyFormModal } from '@/features/properties/components/PropertyFormModal';
import { PropertyTable } from '@/features/properties/components/PropertyTable';
import { useCreateProperty, useProperties } from '@/features/properties/hooks/useProperties';
import { useLookups } from '@/features/settings/hooks/useSettings';
import { useNotice } from '@/hooks/useNotice';
import { can } from '@/lib/permissions/can';
import { formatDate } from '@/lib/utils/format';
import { useAuthStore } from '@/store/auth.store';

function Field({ label, children }) {
  return (
    <div className="crm-col-sm-6 crm-col-lg-4">
      <dt className="crm-small crm-muted crm-normal">{label}</dt>
      <dd className="crm-flush">{children || '—'}</dd>
    </div>
  );
}

/** One project with its units. A project with reserved, booked or sold units cannot be archived (the API refuses). */
export function ProjectDetailPage() {
  const { projectId } = useParams();
  const permissions = useAuthStore((s) => s.permissions);
  const canManage = can(permissions, 'project:manage');
  const canArchive = can(permissions, 'project:archive');
  const canAddUnits = can(permissions, 'property:manage');
  const project = useProject(projectId);
  const [page, setPage] = useState(1);
  const units = useProperties({ projectId, page, limit: 10, sort: 'unitNumber' }, { enabled: can(permissions, 'property:view') });
  const lookups = useLookups();
  const managers = useUserOptions(canManage);
  const update = useUpdateProject();
  const archive = useArchiveProject();
  const restore = useRestoreProject();
  const createUnit = useCreateProperty();
  const [dialog, setDialog] = useState(null); // 'edit' | 'archive' | 'unit'
  const { notice, show, clear } = useNotice();

  if (project.isLoading) return <LoadingSkeleton count={5} label="Loading project" />;
  if (project.isError) {
    const notFound = project.error?.status === 404;
    return (
      <ErrorState
        kind={project.error?.status === 403 ? 'forbidden' : 'error'}
        title={notFound ? 'Project not found' : undefined}
        description={notFound ? 'This project does not exist or belongs to another company.' : undefined}
        onRetry={notFound ? undefined : () => project.refetch()}
        action={
          <Button as={Link} to={ROUTES.projects}>
            Back to projects
          </Button>
        }
      />
    );
  }

  const p = project.data.data;
  const currency = lookups.data?.data.currency ?? 'INR';

  async function handleArchive() {
    try {
      if (p.archivedAt) await restore.mutateAsync(p.id);
      else await archive.mutateAsync(p.id);
      show(p.archivedAt ? 'Project restored.' : 'Project archived.');
    } catch (error) {
      show(error.message, 'danger');
    }
    setDialog(null);
  }

  return (
    <div className="crm-stack crm-stack--lg">
      <PageHeader
        title={p.name}
        subtitle={[p.developerName, p.address.city].filter(Boolean).join(' · ')}
        titleExtra={
          <>
            <StatusBadge tone="info">{projectStatusLabel(p.lifecycleStatus)}</StatusBadge>
            {p.archivedAt ? (
              <StatusBadge tone="neutral" dot={false}>
                Archived
              </StatusBadge>
            ) : null}
          </>
        }
        actions={
          <>
            <Button as={Link} to={ROUTES.projects}>
              Back
            </Button>
            {canManage && !p.archivedAt ? <Button onClick={() => setDialog('edit')}>Edit</Button> : null}
            {canArchive ? (
              <Button variant={p.archivedAt ? 'default' : 'danger-outline'} onClick={() => setDialog('archive')}>
                {p.archivedAt ? 'Restore' : 'Archive'}
              </Button>
            ) : null}
          </>
        }
      />
      <NoticeBanner notice={notice} onClose={clear} />

      <Card body>
        <h2 className="crm-card-title crm-card-title--spaced">Details</h2>
        <dl className="crm-grid crm-flush">
          <Field label="Address">{[p.address.line1, p.address.locality, p.address.city, p.address.state, p.address.pincode].filter(Boolean).join(', ')}</Field>
          <Field label="Project type">{projectTypeLabel(p.projectType)}</Field>
          <Field label="Project manager">{p.managerName}</Field>
          <Field label="Map location">
            {p.coordinates ? (
              <a href={`https://www.google.com/maps?q=${p.coordinates.lat},${p.coordinates.lng}`} target="_blank" rel="noopener noreferrer" className="crm-link">
                {p.coordinates.lat}, {p.coordinates.lng}
              </a>
            ) : null}
          </Field>
          <Field label="RERA number">{p.rera.number}</Field>
          <Field label="Expected completion">{p.expectedCompletionDate ? formatDate(p.expectedCompletionDate) : null}</Field>
          <Field label="Website">{p.isPublished ? 'Published' : 'Not published'}</Field>
          <div className="crm-col-12">
            <dt className="crm-small crm-muted crm-normal">Amenities</dt>
            <dd className="crm-flush">{p.amenities.length ? p.amenities.join(', ') : '—'}</dd>
          </div>
          {p.description ? (
            <div className="crm-col-12">
              <dt className="crm-small crm-muted crm-normal">About</dt>
              <dd className="crm-flush crm-prewrap">
                {p.description}
              </dd>
            </div>
          ) : null}
        </dl>
      </Card>

      <Card body>
        <h2 className="crm-card-title crm-card-title--spaced">Photos</h2>
        <PhotoGallery kind="projects" ownerId={p.id} canManage={canManage} readOnly={Boolean(p.archivedAt)} />
      </Card>

      <Card body className="crm-stack">
        <h2 className="crm-card-title">Brochure and floor plans</h2>
        <ProjectDocuments projectId={p.id} kind="brochure" canManage={canManage} readOnly={Boolean(p.archivedAt)} />
        <ProjectDocuments projectId={p.id} kind="floor_plan" canManage={canManage} readOnly={Boolean(p.archivedAt)} />
      </Card>

      <Card body className="crm-stack">
        <div className="crm-cluster crm-cluster--between">
          <div>
            <h2 className="crm-card-title crm-mb-1">Units</h2>
            <UnitStats stats={p.stats} />
          </div>
          {canAddUnits && !p.archivedAt ? (
            <Button icon={<PlusLg />} onClick={() => setDialog('unit')}>
              Add unit
            </Button>
          ) : null}
        </div>
        {!can(permissions, 'property:view') ? null : units.isLoading ? (
          <LoadingSkeleton variant="table" count={3} columns={4} label="Loading units" />
        ) : units.isError ? (
          <ErrorState compact onRetry={() => units.refetch()} />
        ) : !units.data.data.length ? (
          <EmptyState compact title="No units yet" description="Add the apartments, villas or plots in this project." />
        ) : (
          <>
            <PropertyTable items={units.data.data} currency={currency} showProject={false} />
            <Pagination meta={units.data.meta} onPageChange={setPage} />
          </>
        )}
      </Card>

      {dialog === 'edit' ? (
        <ProjectFormModal
          mode="edit"
          project={p}
          managers={managers.data?.data ?? []}
          onClose={() => setDialog(null)}
          onSubmit={async (body) => {
            await update.mutateAsync({ id: p.id, body });
            setDialog(null);
            show('Project updated.');
          }}
        />
      ) : null}
      {dialog === 'unit' ? (
        <PropertyFormModal
          mode="create"
          fixedProjectId={p.id}
          projects={[{ id: p.id, name: p.name }]}
          currency={currency}
          onClose={() => setDialog(null)}
          onSubmit={async (body) => {
            await createUnit.mutateAsync({ ...body, projectId: p.id });
            setDialog(null);
            show('Unit added.');
          }}
        />
      ) : null}
      {dialog === 'archive' ? (
        <Modal
          open
          title={p.archivedAt ? `Restore ${p.name}?` : `Archive ${p.name}?`}
          description={p.archivedAt ? 'The project returns to the active list.' : 'Archived projects are hidden from pickers. A project with reserved, booked or sold units cannot be archived.'}
          onClose={() => setDialog(null)}
          onSubmit={handleArchive}
          submitText={p.archivedAt ? 'Restore' : 'Archive'}
        />
      ) : null}
    </div>
  );
}
