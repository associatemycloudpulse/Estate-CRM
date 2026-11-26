import { Suspense, useRef } from 'react';
import { Outlet } from 'react-router-dom';
import { AutoBreadcrumbs } from '@/components/navigation/AutoBreadcrumbs';
import { GlobalBackButton } from '@/components/navigation/GlobalBackButton';
import { UnsavedChangesGuard } from '@/components/navigation/UnsavedChangesGuard';
import { Header } from '@/components/navigation/Header';
import { Sidebar } from '@/components/navigation/Sidebar';
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton';
import { AccessBanner } from '@/features/auth/components/AccessBanner';
import { applyCrmOptions } from '@/features/settings/crmOptions';
import { useLookups } from '@/features/settings/hooks/useSettings';
import { setDateFormat } from '@/lib/utils/dateFormat';
import { useTableLabels } from '@/lib/ui/tableLabels';
import { useActivityHeartbeat } from '@/lib/auth/useActivityHeartbeat';
import { useRealtime } from '@/lib/realtime/useRealtime';
import { useUiStore } from '@/store/ui.store';
import './DashboardLayout.css';

export function DashboardLayout() {
  const mobileNavOpen = useUiStore((s) => s.mobileNavOpen);
  const setMobileNavOpen = useUiStore((s) => s.setMobileNavOpen);
  useRealtime();
  useActivityHeartbeat(); // tells the server the person is really here, so the 60-minute idle limit counts real use only
  // The company's labels and date format apply everywhere. People without access to the lookups simply keep the defaults.
  const lookups = useLookups({ retry: false }).data?.data;
  applyCrmOptions(lookups);
  if (lookups?.dateFormat) setDateFormat(lookups.dateFormat);
  const content = useRef(null);
  useTableLabels(content); // column names on table cells, for the phone card layout

  return (
    <div className="crm-shell">
      <Sidebar />
      {mobileNavOpen ? (
        <button type="button" className="crm-shell__backdrop" aria-label="Close navigation" onClick={() => setMobileNavOpen(false)} />
      ) : null}
      <div className="crm-shell__main">
        <Header />
        <main className="crm-shell__content" ref={content}>
          <UnsavedChangesGuard />
          <div className="crm-shell__top">
            <GlobalBackButton />
            <AutoBreadcrumbs />
          </div>
          <AccessBanner />
          <Suspense fallback={<LoadingSkeleton count={4} label="Loading page" />}>
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  );
}
