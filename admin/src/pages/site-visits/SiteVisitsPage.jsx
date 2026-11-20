import { useState } from 'react';
import Form from 'react-bootstrap/Form';
import { PlusLg } from 'react-bootstrap-icons';
import { Button, EmptyState, ErrorState, LoadingSkeleton, NoticeBanner, PageHeader, Pagination, Tabs } from '@/components/ui';
import { useUserOptions } from '@/features/leads/hooks/useLeads';
import { VisitTable } from '@/features/site-visits/components/VisitTable';
import { useVisitDialogs } from '@/features/site-visits/components/useVisitDialogs';
import { useSiteVisits } from '@/features/site-visits/hooks/useSiteVisits';
import { useNotice } from '@/hooks/useNotice';
import { can } from '@/lib/permissions/can';
import { useAuthStore } from '@/store/auth.store';
import { SiteVisitNav } from '@/features/site-visits/components/SiteVisitNav';

const EMPTY_TEXT = {
  today: ['No visits today', 'Visits scheduled for today appear here.'],
  upcoming: ['No upcoming visits', 'Schedule a visit for a lead who wants to see a property.'],
  past: ['No past visits yet', 'Completed, cancelled and missed visits are listed here.'],
};

/** One tab's list. Mounted only while its tab is active, so each tab loads on demand. */
function VisitBucket({ bucket, status, canManage, onAction }) {
  const [page, setPage] = useState(1);
  const list = useSiteVisits({ bucket, status, page, limit: 10 });

  if (list.isLoading) return <LoadingSkeleton variant="table" count={4} columns={6} label="Loading visits" />;
  if (list.isError) return <ErrorState kind={list.error?.status === 403 ? 'forbidden' : 'error'} onRetry={() => list.refetch()} retrying={list.isFetching} />;
  if (!list.data.data.length) {
    const [title, description] = EMPTY_TEXT[bucket];
    return <EmptyState title={title} description={description} />;
  }
  return (
    <>
      <VisitTable items={list.data.data} canManage={canManage} onAction={onAction} />
      <Pagination meta={list.data.meta} onPageChange={setPage} className="crm-mt-3" />
    </>
  );
}

export function SiteVisitsPage() {
  const permissions = useAuthStore((s) => s.permissions);
  const canManage = can(permissions, 'sitevisit:manage');
  const canAssign = can(permissions, 'lead:assign');
  const [tab, setTab] = useState('upcoming');
  const [status, setStatus] = useState('');
  const { notice, show, clear } = useNotice();
  const owners = useUserOptions(canAssign);
  const { open, dialogs } = useVisitDialogs({ owners: canAssign ? (owners.data?.data ?? []) : undefined, onMessage: show });

  const content = (bucket) => <VisitBucket key={`${bucket}-${status}`} bucket={bucket} status={status || undefined} canManage={canManage} onAction={open} />;

  return (
    <div className="crm-stack crm-stack--lg">
      <PageHeader
        title="Site visits"
        subtitle="Schedule, confirm and record property visits."
        actions={
          canManage ? (
            <Button variant="primary" icon={<PlusLg />} onClick={() => open('create')}>
              Schedule visit
            </Button>
          ) : null
        }
      />
      <SiteVisitNav />
      <NoticeBanner notice={notice} onClose={clear} />
      <Form.Select aria-label="Filter by status" value={status} onChange={(e) => setStatus(e.target.value)} className="crm-fit">
        <option value="">All statuses</option>
        <option value="scheduled">Scheduled</option>
        <option value="confirmed">Confirmed</option>
        <option value="completed">Completed</option>
        <option value="cancelled">Cancelled</option>
        <option value="no_show">No-show</option>
      </Form.Select>
      <Tabs
        ariaLabel="Visit lists"
        activeKey={tab}
        onChange={setTab}
        items={[
          { key: 'today', label: 'Today', content: content('today') },
          { key: 'upcoming', label: 'Upcoming', content: content('upcoming') },
          { key: 'past', label: 'Past', content: content('past') },
        ]}
      />
      {dialogs}
    </div>
  );
}
