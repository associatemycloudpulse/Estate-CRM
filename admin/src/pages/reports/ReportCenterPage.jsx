import { useState } from 'react';
import { Link } from 'react-router-dom';
import { NoticeBanner, PageHeader, Tabs } from '@/components/ui';
import { ROUTES } from '@/constants/routePaths';
import { useProjectOptions } from '@/features/projects/hooks/useProjects';
import { useUserOptions } from '@/features/leads/hooks/useLeads';
import { ConversionPanel, EstatePanel, LeadsPanel, MarketingPanel, TeamPanel } from '@/features/reports/hub/ReportPanels';
import { ReportFilters, customInvalid, emptyFilters, toParams } from '@/features/reports/hub/ReportFilters';
import { useLookups } from '@/features/settings/hooks/useSettings';
import { toQueryString } from '@/lib/api/query';
import { downloadFile } from '@/lib/api/download';
import { useNotice } from '@/hooks/useNotice';
import { can } from '@/lib/permissions/can';
import { useAuthStore } from '@/store/auth.store';

const TABS = [
  ['leads', 'Leads'],
  ['team', 'Agents & teams'],
  ['estate', 'Real estate'],
  ['marketing', 'Marketing'],
  ['conversion', 'Conversion'],
];

/**
 * Report center: lead, agent and team, real-estate, marketing and conversion reports for one period and one set of
 * filters, each compared with the previous equivalent period, and exportable as CSV, XLSX or PDF. Everything is computed
 * on the server over the caller's own data scope; the screen only displays it.
 */
export function ReportCenterPage() {
  const permissions = useAuthStore((s) => s.permissions);
  const [filters, setFilters] = useState(emptyFilters);
  const [tab, setTab] = useState('leads');
  const [exporting, setExporting] = useState(null);
  const { notice, show, clear } = useNotice();
  const lookups = useLookups();
  const canPickAgent = can(permissions, 'lead:assign');
  const owners = useUserOptions(canPickAgent);
  const projects = useProjectOptions(can(permissions, 'project:view'));
  const currency = lookups.data?.data.currency ?? 'INR';
  const invalid = customInvalid(filters);
  const params = toParams(filters);

  async function handleExport(format) {
    setExporting(format);
    try {
      await downloadFile(`/reports/export${toQueryString({ ...params, report: tab, format })}`, `${tab}-report.${format}`);
      show(`Exported the ${TABS.find(([k]) => k === tab)[1]} report as ${format.toUpperCase()}.`);
    } catch (error) {
      show(error.message || 'Could not export the report', 'danger');
    } finally {
      setExporting(null);
    }
  }

  const panel = { params, currency };
  const marketing = { ...panel, sources: lookups.data?.data.sources ?? [], canManageSpend: can(permissions, 'adspend:manage') };
  const only = (key, element) => (tab === key && !invalid ? element : null); // only the open tab loads its data

  return (
    <div className="crm-stack crm-stack--lg">
      <PageHeader
        title="Report center"
        subtitle="Leads, agents and teams, projects, marketing and conversion for any period, compared with the one before."
        actions={
          <Link to={ROUTES.reports} className="btn btn-outline-secondary btn-sm">
            Back to Reports
          </Link>
        }
      />
      <NoticeBanner notice={notice} onClose={clear} />
      <ReportFilters
        value={filters}
        onChange={setFilters}
        agents={canPickAgent ? (owners.data?.data ?? []) : null}
        teams={lookups.data?.data.teams ?? []}
        projects={projects.data?.data ?? []}
        sources={lookups.data?.data.sources ?? []}
        canExport={can(permissions, 'lead:export')}
        onExport={handleExport}
        exporting={exporting}
      />
      <Tabs
        ariaLabel="Reports"
        activeKey={tab}
        onChange={setTab}
        items={[
          { key: 'leads', label: 'Leads', content: only('leads', <LeadsPanel {...panel} />) },
          { key: 'team', label: 'Agents & teams', content: only('team', <TeamPanel {...panel} />) },
          { key: 'estate', label: 'Real estate', content: only('estate', <EstatePanel {...panel} />) },
          { key: 'marketing', label: 'Marketing', content: only('marketing', <MarketingPanel {...marketing} />) },
          { key: 'conversion', label: 'Conversion', content: only('conversion', <ConversionPanel {...panel} />) },
        ]}
      />
    </div>
  );
}
