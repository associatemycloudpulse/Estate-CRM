import { useState } from 'react';
import Card from 'react-bootstrap/Card';
import Form from 'react-bootstrap/Form';
import { Database, Files, ShieldLock } from 'react-bootstrap-icons';
import { DataTable, Pagination, StackedWhen, StatCard, StatusBadge } from '@/components/ui';
import { FileLimitsCard } from '@/features/settings/components/FileLimitsCard';
import { useFiles, usePlatformLimits, useStorageSummary } from '@/features/settings/hooks/useSettings';
import { can } from '@/lib/permissions/can';
import { formatFileSize } from '@/lib/utils/format';
import { useAuthStore } from '@/store/auth.store';

const OWNERS = [['', 'Every record'], ['lead', 'Leads'], ['customer', 'Customers'], ['booking', 'Bookings'], ['payment', 'Payments'], ['site_visit', 'Site visits'], ['project', 'Projects'], ['property', 'Properties'], ['company', 'Company']];
const PROVIDER = { local: 'Server disk', s3: 'S3-compatible bucket', custom: 'Custom' };

/**
 * Metadata of every file the company holds, plus storage use. Reading only: a file is opened from the record it belongs to,
 * so the person's access to that record decides whether they can see it. The Super Admin and the Admin can change the limits.
 */
export function FilesPanel() {
  const roleKey = useAuthStore((s) => s.user?.roleKey);
  const permissions = useAuthStore((s) => s.permissions);
  const mayEditLimits = (roleKey === 'super_admin' || roleKey === 'company_admin') && can(permissions, 'settings:manage');
  const summary = useStorageSummary();
  const limits = usePlatformLimits();
  const [filters, setFilters] = useState({ ownerType: '', deleted: 'false', page: 1 });
  const files = useFiles({ limit: 15, page: filters.page, ownerType: filters.ownerType || undefined, deleted: filters.deleted });
  const s = summary.data?.data;
  const set = (key) => (e) => setFilters((f) => ({ ...f, [key]: e.target.value, page: 1 }));

  const columns = [
    { key: 'name', header: 'File', render: (f) => <span className="crm-cell-wrap crm-strong">{f.name}</span> },
    { key: 'kind', header: 'Type', render: (f) => <div className="crm-cluster crm-cluster--inline"><span>{f.kind.replace(/_/g, ' ')}</span>{f.sensitive ? <StatusBadge tone="warning" size="sm" dot={false}>Sensitive</StatusBadge> : null}</div> },
    { key: 'owner', header: 'Attached to', render: (f) => f.ownerLabel },
    { key: 'size', header: 'Size', render: (f) => formatFileSize(f.size) },
    { key: 'by', header: 'Added by', render: (f) => f.uploadedByName ?? '—' },
    {
      key: 'when',
      header: filters.deleted === 'true' ? 'Removed' : 'Added',
      render: (f) => <StackedWhen value={filters.deleted === 'true' ? f.deletedAt : f.createdAt} />,
    },
  ];

  return (
    <div className="crm-stack crm-stack--lg">
      <div className="crm-grid crm-grid--lg">
        <div className="crm-col-6 crm-col-md-3"><StatCard label="Storage used" value={s ? formatFileSize(s.usedBytes) : '—'} icon={<Database />} loading={summary.isLoading} hint={s?.quotaMb ? `of ${s.quotaMb} MB` : 'No quota set'} /></div>
        <div className="crm-col-6 crm-col-md-3"><StatCard label="Files" value={s?.files ?? '—'} icon={<Files />} loading={summary.isLoading} hint="Not removed" /></div>
        <div className="crm-col-6 crm-col-md-3"><StatCard label="Largest upload" value={s?.maxFileMb ? `${s.maxFileMb} MB` : 'Default'} icon={<ShieldLock />} loading={summary.isLoading} hint={mayEditLimits ? 'Change it below' : 'Set by an administrator'} /></div>
        <div className="crm-col-6 crm-col-md-3"><StatCard label="Kept after removal" value={s ? `${s.deletedFileRetentionDays} days` : '—'} icon={<ShieldLock />} loading={summary.isLoading} hint={s ? `Stored on: ${PROVIDER[s.provider] ?? s.provider}` : undefined} /></div>
      </div>
      {mayEditLimits && limits.data ? <FileLimitsCard limits={limits.data.data} /> : null}
      <Card body className="crm-stack">
        <div className="crm-cluster">
          <Form.Select aria-label="Filter by record type" value={filters.ownerType} onChange={set('ownerType')} className="crm-fit">
            {OWNERS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </Form.Select>
          <Form.Select aria-label="Show files" value={filters.deleted} onChange={set('deleted')} className="crm-fit">
            <option value="false">Current files</option>
            <option value="true">Removed, waiting to be erased</option>
          </Form.Select>
        </div>
        <DataTable caption="Files" columns={columns} rows={files.data?.data} loading={files.isLoading} error={files.isError ? files.error : null} onRetry={() => files.refetch()} emptyTitle={filters.deleted === 'true' ? 'Nothing waiting to be erased' : 'No files yet'} emptyDescription="Files are added from leads, customers, bookings, payments, site visits, projects and properties." maxHeight="30rem" />
        {files.data ? <Pagination meta={files.data.meta} onPageChange={(page) => setFilters((f) => ({ ...f, page }))} /> : null}
        <p className="crm-small crm-muted crm-flush">
          {limits.data?.data.maxFileMb ? `Uploads are limited to ${limits.data.data.maxFileMb} MB. ` : ''}
          Files are private: they are opened from the record they belong to, and sensitive documents need extra permission.
        </p>
      </Card>
    </div>
  );
}
