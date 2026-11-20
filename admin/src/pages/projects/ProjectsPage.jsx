import { useState } from 'react';
import Form from 'react-bootstrap/Form';
import Table from 'react-bootstrap/Table';
import { Link } from 'react-router-dom';
import { PlusLg } from 'react-bootstrap-icons';
import { Button, EmptyState, ErrorState, LoadingSkeleton, NoticeBanner, PageHeader, Pagination, SearchBar, StatusBadge } from '@/components/ui';
import { projectDetailPath } from '@/constants/routePaths';
import { PROJECT_STATUSES, PROJECT_TYPES, ProjectFormModal, projectStatusLabel, projectTypeLabel } from '@/features/projects/components/ProjectFormModal';
import { UnitStats } from '@/features/projects/components/UnitStats';
import { useUserOptions } from '@/features/leads/hooks/useLeads';
import { useCreateProject, useProjects } from '@/features/projects/hooks/useProjects';
import { useLookups } from '@/features/settings/hooks/useSettings';
import { useNotice } from '@/hooks/useNotice';
import { can } from '@/lib/permissions/can';
import { formatMoney } from '@/lib/utils/money';
import { useAuthStore } from '@/store/auth.store';

const PAGE_SIZE = 10;
const EMPTY = { search: '', lifecycleStatus: '', projectType: '', managerId: '', archived: 'exclude' };

/** "₹45,00,000 – ₹1,20,00,000", one price when they match, a dash when there are no units. */
function priceRange(stats, currency) {
  if (stats?.minPriceMinor == null) return <span className="crm-muted">—</span>;
  if (stats.minPriceMinor === stats.maxPriceMinor) return formatMoney(stats.minPriceMinor, currency);
  return `${formatMoney(stats.minPriceMinor, currency)} – ${formatMoney(stats.maxPriceMinor, currency)}`;
}

/** Projects list with live unit counts per status. */
export function ProjectsPage() {
  const canManage = can(useAuthStore((s) => s.permissions), 'project:manage');
  const [params, setParams] = useState({ page: 1, limit: PAGE_SIZE, sort: 'name', ...EMPTY });
  const [creating, setCreating] = useState(false);
  const { notice, show, clear } = useNotice();
  const projects = useProjects(params);
  const managers = useUserOptions(canManage);
  const currency = useLookups().data?.data.currency ?? 'INR';
  const managerList = managers.data?.data ?? [];
  const create = useCreateProject();
  const hasFilters = Boolean(params.search || params.lifecycleStatus || params.projectType || params.managerId || params.archived !== 'exclude');
  const set = (key) => (e) => setParams((p) => ({ ...p, [key]: e.target.value, page: 1 }));

  async function handleCreate(body) {
    await create.mutateAsync(body);
    setCreating(false);
    show('Project created.');
  }

  let body;
  if (projects.isLoading) body = <LoadingSkeleton variant="table" count={5} columns={7} label="Loading projects" />;
  else if (projects.isError) {
    body = <ErrorState kind={projects.error?.status === 403 ? 'forbidden' : 'error'} onRetry={() => projects.refetch()} retrying={projects.isFetching} />;
  } else if (!projects.data.data.length) {
    body = (
      <EmptyState
        title={hasFilters ? 'No projects match your filters' : 'No projects yet'}
        description={hasFilters ? 'Try a different search or clear the filters.' : 'Add a project, then add its units to the inventory.'}
        action={
          hasFilters ? (
            <Button onClick={() => setParams((p) => ({ ...p, ...EMPTY, page: 1 }))}>Clear filters</Button>
          ) : canManage ? (
            <Button variant="primary" icon={<PlusLg />} onClick={() => setCreating(true)}>
              Add project
            </Button>
          ) : null
        }
      />
    );
  } else {
    body = (
      <>
        <div className="table-responsive">
          <Table hover className="crm-table">
            <thead>
              <tr>
                <th scope="col">Project</th>
                <th scope="col">Location</th>
                <th scope="col">Type</th>
                <th scope="col">Status</th>
                <th scope="col">Units</th>
                <th scope="col">Price range</th>
                <th scope="col">Manager</th>
              </tr>
            </thead>
            <tbody>
              {projects.data.data.map((p) => (
                <tr key={p.id}>
                  <td>
                    <Link to={projectDetailPath(p.id)} className="crm-strong crm-link">
                      {p.name}
                    </Link>
                    {p.developerName ? <div className="crm-small crm-muted">{p.developerName}</div> : null}
                  </td>
                  <td>
                    {p.address.city}
                    {p.address.locality ? <div className="crm-small crm-muted">{p.address.locality}</div> : null}
                  </td>
                  <td>{projectTypeLabel(p.projectType)}</td>
                  <td>
                    <StatusBadge tone={p.lifecycleStatus === 'ready_to_move' || p.lifecycleStatus === 'completed' ? 'success' : 'info'} size="sm">
                      {projectStatusLabel(p.lifecycleStatus)}
                    </StatusBadge>
                    {p.archivedAt ? <span className="crm-ms-2 crm-small crm-muted">Archived</span> : null}
                  </td>
                  <td>
                    <UnitStats stats={p.stats} />
                  </td>
                  <td className="text-nowrap">{priceRange(p.stats, currency)}</td>
                  <td>{p.managerName ?? <span className="crm-muted">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
        <Pagination meta={projects.data.meta} onPageChange={(page) => setParams((p) => ({ ...p, page }))} className="crm-mt-3" />
      </>
    );
  }

  return (
    <div className="crm-stack crm-stack--lg">
      <PageHeader
        title="Projects"
        subtitle="Developments and the units inside them."
        actions={
          canManage ? (
            <Button variant="primary" icon={<PlusLg />} onClick={() => setCreating(true)}>
              Add project
            </Button>
          ) : null
        }
      />
      <NoticeBanner notice={notice} onClose={clear} />
      <div className="crm-cluster">
        <SearchBar
          ariaLabel="Search projects"
          placeholder="Search name, developer or city"
          value={params.search}
          onSearch={(search) => setParams((p) => ({ ...p, search, page: 1 }))}
          className="crm-grow"
        />
        <Form.Select aria-label="Filter by status" value={params.lifecycleStatus} onChange={set('lifecycleStatus')} className="crm-fit">
          <option value="">All statuses</option>
          {PROJECT_STATUSES.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </Form.Select>
        <Form.Select aria-label="Filter by type" value={params.projectType} onChange={set('projectType')} className="crm-fit">
          <option value="">All types</option>
          {PROJECT_TYPES.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </Form.Select>
        {canManage && managerList.length ? (
          <Form.Select aria-label="Filter by manager" value={params.managerId} onChange={set('managerId')} className="crm-fit">
            <option value="">All managers</option>
            {managerList.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </Form.Select>
        ) : null}
        <Form.Select aria-label="Archived projects" value={params.archived} onChange={set('archived')} className="crm-fit">
          <option value="exclude">Active projects</option>
          <option value="only">Archived only</option>
          <option value="include">Active and archived</option>
        </Form.Select>
      </div>
      {body}
      {creating ? <ProjectFormModal mode="create" managers={managerList} onClose={() => setCreating(false)} onSubmit={handleCreate} /> : null}
    </div>
  );
}
