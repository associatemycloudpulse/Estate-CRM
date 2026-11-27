import Card from 'react-bootstrap/Card';
import { PersonCheck, PersonLock, ShieldLock, ToggleOff, People } from 'react-bootstrap-icons';
import { Link } from 'react-router-dom';
import { EmptyState, ErrorState, LoadingSkeleton, StackedWhen, StatCard } from '@/components/ui';
import { ROUTES } from '@/constants/routePaths';
import { useSuperOverview } from '@/features/super-admin/hooks/useSuperAdmin';
import './SuperOverview.css';

/** Account counts, seat usage, how much is restricted, and the latest Super Admin actions. */
export function SuperOverview() {
  const overview = useSuperOverview();
  if (overview.isLoading) return <LoadingSkeleton count={4} label="Loading overview" />;
  if (overview.isError) return <ErrorState onRetry={() => overview.refetch()} retrying={overview.isFetching} />;

  const { counts, byRole, recentActions, company } = overview.data.data;
  const seats = counts.maxUsers != null ? `${counts.seatsUsed} / ${counts.maxUsers}` : String(counts.seatsUsed);
  return (
    <div className="crm-stack crm-stack--lg">
      <div className="crm-roles-stats" aria-label="Control summary">
        <StatCard label="Staff accounts" value={counts.users} icon={<People />} hint={`${counts.active} active · ${counts.inactive} inactive`} />
        <StatCard label="Admins" value={counts.admins} icon={<ShieldLock />} tone="info" hint={`${counts.superAdmins} Super Admin${counts.superAdmins === 1 ? '' : 's'}`} />
        <StatCard label="Restricted people" value={counts.restricted} icon={<PersonLock />} tone={counts.restricted ? 'warning' : 'success'} hint="Limited by you" />
        <StatCard label="Seats used" value={seats} icon={<PersonCheck />} tone="accent" hint={counts.maxUsers != null ? 'Limit set by you' : 'No limit set'} />
        <StatCard label="Modules off" value={counts.disabledModules} icon={<ToggleOff />} tone={counts.disabledModules ? 'warning' : 'success'} hint="Switched off for everyone else" />
      </div>

      <div className="crm-grid crm-grid--lg">
        <div className="crm-col-lg-5">
          <Card body className="crm-no-hover crm-so__card">
            <div className="crm-panel__head">
              <h2 className="crm-card-title">{company.name}</h2>
              <span className="crm-muted crm-small">Accounts by role</span>
            </div>
            <ul className="crm-feed" aria-label="Accounts by role">
              {byRole.map((r) => (
                <li key={r.key} className="crm-feed__row">
                  <span className="crm-feed__title">{r.name}</span>
                  <span className="crm-so__count">{r.count}</span>
                </li>
              ))}
            </ul>
          </Card>
        </div>
        <div className="crm-col-lg-7">
          <Card body className="crm-no-hover crm-so__card">
            <div className="crm-panel__head">
              <h2 className="crm-card-title">Recent Super Admin actions</h2>
              <Link to={ROUTES.auditLogs} className="crm-link crm-panel__link">
                Audit logs
              </Link>
            </div>
            {recentActions.length === 0 ? (
              <EmptyState compact title="No Super Admin actions yet" description="Restrictions, lifted restrictions and company control changes appear here." />
            ) : (
              <ul className="crm-feed crm-so__actions" aria-label="Recent Super Admin actions">
                {recentActions.map((a) => (
                  <li key={a.id} className="crm-feed__row">
                    <div className="crm-feed__main">
                      <span className="crm-feed__title">{a.summary}</span>
                      <span className="crm-feed__sub">{a.actorName ?? 'System'}</span>
                    </div>
                    <div className="crm-feed__side crm-so__when">
                      <StackedWhen value={a.createdAt} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
