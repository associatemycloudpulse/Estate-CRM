import { Suspense, useEffect, useRef } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { AutoBreadcrumbs } from '@/components/navigation/AutoBreadcrumbs';
import { GlobalBackButton } from '@/components/navigation/GlobalBackButton';
import { UnsavedChangesGuard } from '@/components/navigation/UnsavedChangesGuard';
import { Header } from '@/components/navigation/Header';
import { Sidebar } from '@/components/navigation/Sidebar';
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton';
import { ROUTES } from '@/constants/routePaths';
import { AccessBanner } from '@/features/auth/components/AccessBanner';
import { applyCrmOptions } from '@/features/settings/crmOptions';
import { useLookups } from '@/features/settings/hooks/useSettings';
import { setDateFormat } from '@/lib/utils/dateFormat';
import { useTableLabels } from '@/lib/ui/tableLabels';
import { useStickyPageHead } from '@/lib/ui/useStickyPageHead';
import { useActivityHeartbeat } from '@/lib/auth/useActivityHeartbeat';
import { useRealtime } from '@/lib/realtime/useRealtime';
import { useUiStore } from '@/store/ui.store';
import './DashboardLayout.css';

/** Small laptops and half-width windows: the sidebar folds to icons by itself so the page has room. */
const NARROW_DESKTOP = '(min-width: 992px) and (max-width: 1199.98px)';
/** The inbox has three panels, so there the sidebar folds earlier: from about 120% browser zoom. */
const NARROW_INBOX = '(min-width: 992px) and (max-width: 1649.98px)';

function useAutoCollapsedSidebar() {
  const setSidebarCollapsed = useUiStore((s) => s.setSidebarCollapsed);
  useEffect(() => {
    const query = window.matchMedia?.(NARROW_DESKTOP);
    if (!query) return undefined;
    if (query.matches) setSidebarCollapsed(true);
    const onChange = (event) => setSidebarCollapsed(event.matches);
    query.addEventListener?.('change', onChange);
    return () => query.removeEventListener?.('change', onChange);
  }, [setSidebarCollapsed]);
}

/** While the inbox is open (and the window is narrow enough) the sidebar folds; leaving puts it back as it was. */
function useInboxSidebar() {
  const onInbox = useLocation().pathname === ROUTES.inbox;
  const setSidebarCollapsed = useUiStore((s) => s.setSidebarCollapsed);
  useEffect(() => {
    const query = onInbox ? window.matchMedia?.(NARROW_INBOX) : null;
    if (!query) return undefined;
    const narrow = () => Boolean(window.matchMedia(NARROW_DESKTOP).matches);
    // What the person chose themselves, as opposed to a fold the window size had already made.
    const chosen = useUiStore.getState().sidebarCollapsed && !narrow();
    const apply = (matches) => setSidebarCollapsed(matches || narrow() || chosen);
    apply(query.matches);
    const onChange = (event) => apply(event.matches);
    query.addEventListener?.('change', onChange);
    return () => {
      query.removeEventListener?.('change', onChange);
      setSidebarCollapsed(narrow() || chosen);
    };
  }, [onInbox, setSidebarCollapsed]);
}

export function DashboardLayout() {
  const mobileNavOpen = useUiStore((s) => s.mobileNavOpen);
  const setMobileNavOpen = useUiStore((s) => s.setMobileNavOpen);
  const sidebarHidden = useUiStore((s) => s.sidebarHidden);
  useAutoCollapsedSidebar();
  useInboxSidebar();
  useRealtime();
  useActivityHeartbeat(); // tells the server the person is really here, so the 60-minute idle limit counts real use only
  // The company's labels and date format apply everywhere. People without access to the lookups simply keep the defaults.
  const lookups = useLookups({ retry: false }).data?.data;
  applyCrmOptions(lookups);
  if (lookups?.dateFormat) setDateFormat(lookups.dateFormat);
  const content = useRef(null);
  useTableLabels(content); // column names on table cells, for the phone card layout
  // Everywhere but the dashboard, the header, the Back / breadcrumb row and the page title stay put while scrolling.
  const stickyHead = useLocation().pathname !== ROUTES.dashboard;
  const shell = useRef(null);
  useStickyPageHead(shell, stickyHead);

  return (
    <div ref={shell} className={`crm-shell${sidebarHidden ? ' crm-shell--no-sidebar' : ''}${stickyHead ? ' crm-shell--sticky-head' : ''}`}>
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
