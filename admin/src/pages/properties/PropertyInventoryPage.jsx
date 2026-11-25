import { useMemo, useState } from 'react';
import Form from 'react-bootstrap/Form';
import { PlusLg } from 'react-bootstrap-icons';
import { Button, EmptyState, ErrorState, LoadingSkeleton, NoticeBanner, PageHeader, Pagination, SearchBar, StatCard } from '@/components/ui';
import { useCreateProject, useProjectOptions } from '@/features/projects/hooks/useProjects';
import { FACINGS, PROPERTY_TYPES, PropertyFormModal } from '@/features/properties/components/PropertyFormModal';
import { PropertyTable } from '@/features/properties/components/PropertyTable';
import { useCreateProperty, useInventorySummary, useProperties } from '@/features/properties/hooks/useProperties';
import { useLookups } from '@/features/settings/hooks/useSettings';
import { useNotice } from '@/hooks/useNotice';
import { can } from '@/lib/permissions/can';
import { formatMoney, toMinor } from '@/lib/utils/money';
import { useAuthStore } from '@/store/auth.store';

const PAGE_SIZE = 10;
const EMPTY = { search: '', projectId: '', status: '', type: '', configuration: '', facing: '', minPrice: '', maxPrice: '' };
const FILTER_KEYS = Object.keys(EMPTY);
const STATUSES = ['available', 'reserved', 'booked', 'sold', 'unavailable'];

/** Inventory list. The status cards double as filters and show the total list value per status. */
export function PropertyInventoryPage() {
  const canManage = can(useAuthStore((s) => s.permissions), 'property:manage');
  const [params, setParams] = useState({ page: 1, limit: PAGE_SIZE, sort: '-createdAt', ...EMPTY });
  const [creating, setCreating] = useState(false);
  const { notice, show, clear } = useNotice();

  // Prices are typed in whole currency units; the API wants paise.
  const apiParams = useMemo(() => ({ ...params, minPrice: toMinor(params.minPrice) ?? '', maxPrice: toMinor(params.maxPrice) ?? '' }), [params]);
  const priceBackwards = toMinor(params.minPrice) != null && toMinor(params.maxPrice) != null && toMinor(params.minPrice) > toMinor(params.maxPrice);
  const properties = useProperties(apiParams, { enabled: !priceBackwards });
  const summary = useInventorySummary({});
  const projects = useProjectOptions();
  const createProject = useCreateProject();
  const canCreateProject = can(useAuthStore((s) => s.permissions), 'project:manage');
  const lookups = useLookups();
  const create = useCreateProperty();
  const currency = lookups.data?.data.currency ?? 'INR';
  const hasFilters = FILTER_KEYS.some((key) => params[key] !== EMPTY[key]);
  const set = (key) => (e) => setParams((p) => ({ ...p, [key]: e.target.value, page: 1 }));

  async function handleCreate(body) {
    await create.mutateAsync(body);
    setCreating(false);
    show('Property added.');
  }

  let body;
  if (properties.isLoading) body = <LoadingSkeleton variant="table" count={6} columns={5} label="Loading properties" />;
  else if (properties.isError) {
    body = <ErrorState kind={properties.error?.status === 403 ? 'forbidden' : 'error'} onRetry={() => properties.refetch()} retrying={properties.isFetching} />;
  } else if (!properties.data.data.length) {
    body = (
      <EmptyState
        title={hasFilters ? 'No properties match your filters' : 'No properties yet'}
        description={hasFilters ? 'Try a different search or clear the filters.' : 'Add units to a project, or list a standalone property.'}
        action={
          hasFilters ? (
            <Button onClick={() => setParams((p) => ({ ...p, ...EMPTY, page: 1 }))}>Clear filters</Button>
          ) : canManage ? (
            <Button variant="primary" icon={<PlusLg />} onClick={() => setCreating(true)}>
              Add property
            </Button>
          ) : null
        }
      />
    );
  } else {
    body = (
      <>
        <PropertyTable items={properties.data.data} currency={currency} />
        <Pagination meta={properties.data.meta} onPageChange={(page) => setParams((p) => ({ ...p, page }))} className="crm-mt-3" />
      </>
    );
  }

  const s = summary.data?.data;
  return (
    <div className="crm-stack crm-stack--lg">
      <PageHeader
        title="Property inventory"
        subtitle="Every unit and listing, with live availability."
        actions={
          canManage ? (
            <Button variant="primary" icon={<PlusLg />} onClick={() => setCreating(true)}>
              Add property
            </Button>
          ) : null
        }
      />
      <NoticeBanner notice={notice} onClose={clear} />

      <div className="crm-kpi-grid">
        {STATUSES.map((st) => (
          <StatCard
              key={st}
              label={st[0].toUpperCase() + st.slice(1)}
              value={s?.byStatus[st].count ?? '—'}
              loading={summary.isLoading}
              hint={s ? formatMoney(s.byStatus[st].valueMinor, currency) : undefined}
              onClick={() => setParams((p) => ({ ...p, status: p.status === st ? '' : st, page: 1 }))}
            />
        ))}
      </div>

      <div className="crm-cluster">
        <SearchBar
          ariaLabel="Search properties"
          placeholder="Search title, unit or configuration"
          value={params.search}
          onSearch={(search) => setParams((p) => ({ ...p, search, page: 1 }))}
          className="crm-grow"
        />
        <Form.Select aria-label="Filter by project" value={params.projectId} onChange={set('projectId')} className="crm-fit">
          <option value="">All projects</option>
          {(projects.data?.data ?? []).map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </Form.Select>
        <Form.Select aria-label="Filter by status" value={params.status} onChange={set('status')} className="crm-fit">
          <option value="">All statuses</option>
          {STATUSES.map((st) => (
            <option key={st} value={st}>
              {st[0].toUpperCase() + st.slice(1)}
            </option>
          ))}
        </Form.Select>
        <Form.Select aria-label="Filter by type" value={params.type} onChange={set('type')} className="crm-fit">
          <option value="">All types</option>
          {PROPERTY_TYPES.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </Form.Select>
      </div>
      <div className="crm-cluster">
        <Form.Control
          aria-label="Filter by configuration"
          placeholder="Configuration (e.g. 3 BHK)"
          value={params.configuration}
          onChange={set('configuration')}
          className="crm-fit"
        />
        <Form.Select aria-label="Filter by facing" value={params.facing} onChange={set('facing')} className="crm-fit">
          <option value="">Any facing</option>
          {FACINGS.map((f) => (
            <option key={f} value={f}>
              {f.replace('_', '-')}
            </option>
          ))}
        </Form.Select>
        <Form.Control aria-label="Minimum price" placeholder={`Min price (${currency})`} inputMode="numeric" value={params.minPrice} onChange={set('minPrice')} className="crm-fit" />
        <Form.Control aria-label="Maximum price" placeholder={`Max price (${currency})`} inputMode="numeric" value={params.maxPrice} onChange={set('maxPrice')} className="crm-fit" />
        {hasFilters ? <Button onClick={() => setParams((p) => ({ ...p, ...EMPTY, page: 1 }))}>Reset filters</Button> : null}
      </div>
      {priceBackwards ? (
        <div className="crm-small crm-danger" role="alert">
          The minimum price cannot be above the maximum price.
        </div>
      ) : null}
      {body}
      {creating ? (
        <PropertyFormModal
          mode="create"
          projects={projects.data?.data ?? []}
          currency={currency}
          canCreateProject={canCreateProject}
          onCreateProject={async (body) => (await createProject.mutateAsync(body)).data}
          onClose={() => setCreating(false)}
          onSubmit={handleCreate}
        />
      ) : null}
    </div>
  );
}
