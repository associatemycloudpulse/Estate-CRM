import { useSearchParams } from 'react-router-dom';
import { ShieldLock } from 'react-bootstrap-icons';
import { PageHeader, Tabs } from '@/components/ui';
import { AdminAccounts } from '@/features/super-admin/components/AdminAccounts';
import { CompanyControls } from '@/features/super-admin/components/CompanyControls';
import { SuperOverview } from '@/features/super-admin/components/SuperOverview';
import '@/pages/roles/RolesPage.css';

const TABS = [
  { key: 'overview', label: 'Overview', content: <SuperOverview /> },
  { key: 'admins', label: 'Accounts', content: <AdminAccounts /> },
  { key: 'company', label: 'Company controls', content: <CompanyControls /> },
];

/**
 * The Super Admin console: the one place that can restrict any staff account, switch modules off for the whole company, cap staff
 * accounts and edit the company profile. Only the Super Admin role reaches it; the API checks the role too.
 */
export function SuperAdminPage() {
  const [params, setParams] = useSearchParams();
  const requested = params.get('tab');
  const tab = TABS.some((t) => t.key === requested) ? requested : 'overview';

  return (
    <div className="crm-stack crm-stack--lg">
      <PageHeader
        icon={<ShieldLock />}
        eyebrow="Super admin"
        title="Super admin console"
        subtitle="Full control of your company. Only you can restrict accounts, switch modules off and set limits."
      />
      <Tabs
        ariaLabel="Super admin sections"
        items={TABS}
        activeKey={tab}
        onChange={(key) => setParams(key === 'overview' ? {} : { tab: key }, { replace: true })}
      />
    </div>
  );
}
