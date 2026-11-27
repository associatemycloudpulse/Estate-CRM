import { Building, Diagram3, Folder2, Funnel, Gear, PersonCheck, Plug, Sliders, Tags, XCircle } from 'react-bootstrap-icons';
import { useSearchParams } from 'react-router-dom';
import { ErrorState, LoadingSkeleton, NoticeBanner, PageHeader } from '@/components/ui';
import { SideTabs } from '@/components/ui/SideTabs';
import { BranchesPanel } from '@/features/settings/components/BranchesPanel';
import { CompanyLogoCard, NotificationDefaultsCard } from '@/features/settings/components/CompanyProfileExtras';
import { CrmOptionsPanel } from '@/features/settings/components/CrmOptionsPanel';
import { CustomFieldsPanel } from '@/features/settings/components/CustomFieldsPanel';
import { FilesPanel } from '@/features/settings/components/FilesPanel';
import { AssignmentSettingsForm } from '@/features/settings/components/AssignmentSettingsForm';
import { GeneralSettingsForm } from '@/features/settings/components/GeneralSettingsForm';
import { LeadSourcesPanel } from '@/features/settings/components/LeadSourcesPanel';
import { LostReasonsEditor } from '@/features/settings/components/LostReasonsEditor';
import { PipelineStagesEditor } from '@/features/settings/components/PipelineStagesEditor';
import {
  useDeleteStage,
  useSettings,
  useUpdateLostReasons,
  useUpdateSettings,
  useUpdateStages,
} from '@/features/settings/hooks/useSettings';
import { IntegrationsPanel } from '@/pages/settings/IntegrationsPage';
import { useNotice } from '@/hooks/useNotice';
import { can } from '@/lib/permissions/can';
import { useAuthStore } from '@/store/auth.store';

const LAST_SECTION_KEY = 'crm.companySettings.section';

/** The section last open in this browser tab, so coming back to Company settings lands where you left off. */
function rememberedSection() {
  try {
    return window.sessionStorage.getItem(LAST_SECTION_KEY);
  } catch {
    return null;
  }
}

const SETTINGS_TABS = new Set(['general', 'pipeline', 'reasons', 'sources', 'options', 'fields', 'assignment', 'branches', 'files', 'integrations']);

export function CompanySettingsPage() {
  const permissions = useAuthStore((s) => s.permissions);
  const canManage = can(permissions, 'settings:manage');
  const canIntegrations = can(permissions, 'integration:manage');
  const [searchParams, setSearchParams] = useSearchParams();
  const settings = useSettings();
  const updateSettings = useUpdateSettings();
  const updateStages = useUpdateStages();
  const deleteStage = useDeleteStage();
  const updateReasons = useUpdateLostReasons();
  const { notice, show, clear } = useNotice();
  const tabParam = searchParams.get('tab');
  const allowed = (key) => SETTINGS_TABS.has(key) && (key !== 'integrations' || canIntegrations);
  // An explicit ?tab= wins; without one, the section last visited in this session is reopened.
  const activeTab = allowed(tabParam) ? tabParam : tabParam === null && allowed(rememberedSection()) ? rememberedSection() : 'general';

  if (settings.isLoading) return <LoadingSkeleton count={6} label="Loading settings" />;
  if (settings.isError) {
    return (
      <ErrorState
        kind={settings.error?.status === 403 ? 'forbidden' : 'error'}
        onRetry={() => settings.refetch()}
        retrying={settings.isFetching}
      />
    );
  }

  const data = settings.data.data;
  // Remounting on the server's updatedAt resets each draft after a successful save.
  const version = String(data.updatedAt);

  async function saveSettings(body) {
    await updateSettings.mutateAsync(body);
    show('Settings saved.');
  }

  const items = [
    {
      key: 'general',
      label: 'General',
      icon: Gear,
      content: (
        <div className="crm-stack crm-stack--lg">
          <GeneralSettingsForm key={`g-${version}`} settings={data} canManage={canManage} onSave={saveSettings} />
          <CompanyLogoCard canManage={canManage} />
          <NotificationDefaultsCard key={`n-${version}`} settings={data} canManage={canManage} onSave={saveSettings} />
        </div>
      ),
    },
    {
      key: 'pipeline',
      label: 'Pipeline stages',
      icon: Diagram3,
      content: (
        <PipelineStagesEditor
          key={`p-${version}`}
          stages={data.pipelineStages}
          canManage={canManage}
          onSave={async (stages) => {
            await updateStages.mutateAsync(stages);
            show('Pipeline saved.');
          }}
          onDelete={async (stage, migrateToKey) => {
            const res = await deleteStage.mutateAsync({ key: stage.key, migrateToKey });
            const moved = res.data.moved;
            show(moved ? `${stage.name} deleted. ${moved} lead${moved === 1 ? '' : 's'} moved.` : `${stage.name} deleted.`);
          }}
        />
      ),
    },
    {
      key: 'reasons',
      label: 'Lost reasons',
      icon: XCircle,
      content: (
        <LostReasonsEditor
          key={`r-${version}`}
          reasons={data.lostReasons}
          canManage={canManage}
          onSave={async (reasons) => {
            await updateReasons.mutateAsync(reasons);
            show('Lost reasons saved.');
          }}
        />
      ),
    },
    { key: 'sources', label: 'Lead sources', icon: Funnel, content: <LeadSourcesPanel canManage={canManage} /> },
    { key: 'options', label: 'Priorities & types', icon: Tags, content: <CrmOptionsPanel canManage={canManage} /> },
    { key: 'fields', label: 'Custom fields', icon: Sliders, content: <CustomFieldsPanel canManage={canManage} /> },
    {
      key: 'assignment',
      label: 'Assignment & follow-up',
      icon: PersonCheck,
      content: <AssignmentSettingsForm key={`a-${version}`} settings={data} canManage={canManage} onSave={saveSettings} />,
    },
    { key: 'branches', label: 'Branches', icon: Building, content: <BranchesPanel canManage={canManage} /> },
    { key: 'files', label: 'Files & storage', icon: Folder2, content: <FilesPanel /> },
    ...(canIntegrations ? [{ key: 'integrations', label: 'Integrations', icon: Plug, content: <IntegrationsPanel /> }] : []),
  ];

  return (
    <div className="crm-stack crm-stack--lg crm-fixed-head">
      <PageHeader
        title="Company settings"
        subtitle={canManage ? 'Pipeline, lead sources, assignment and regional settings.' : 'View-only. Ask an administrator to change these.'}
      />
      <NoticeBanner notice={notice} onClose={clear} />
      {canManage ? null : (
        <div className="alert alert-info crm-flush" role="status">
          View-only. Ask an administrator to change these.
        </div>
      )}
      <SideTabs
        ariaLabel="Settings sections"
        storageKey="crm.companySettings"
        items={items}
        activeKey={activeTab}
        onChange={(key) => {
          try {
            window.sessionStorage.setItem(LAST_SECTION_KEY, key);
          } catch {
            // storage blocked: the section is simply not remembered
          }
          const next = new URLSearchParams(searchParams);
          // General is the default, so it keeps the plain URL; every other section is deep-linkable.
          if (key === 'general') next.delete('tab');
          else next.set('tab', key);
          setSearchParams(next, { replace: true });
        }}
      />
    </div>
  );
}
