import { List } from 'react-bootstrap-icons';
import { IconButton } from '@/components/ui/Button';
import { GlobalSearch } from '@/components/navigation/GlobalSearch';
import { UserMenu } from '@/components/navigation/UserMenus';
import { HealthIndicator } from '@/features/health/components/HealthIndicator';
import { NotificationBell } from '@/features/notifications/components/NotificationBell';
import { can } from '@/lib/permissions/can';
import { useAuthStore } from '@/store/auth.store';
import { useUiStore } from '@/store/ui.store';
import './Header.css';

/** Top bar: menu button on small screens, search, system status, notifications, and account menu. */
export function Header() {
  const permissions = useAuthStore((s) => s.permissions);
  const setMobileNavOpen = useUiStore((s) => s.setMobileNavOpen);
  const setSidebarCollapsed = useUiStore((s) => s.setSidebarCollapsed);
  const mobileNavOpen = useUiStore((s) => s.mobileNavOpen);
  const sidebarHidden = useUiStore((s) => s.sidebarHidden);
  const toggleSidebarHidden = useUiStore((s) => s.toggleSidebarHidden);

  return (
    <header className="crm-header">
      <div className="crm-header__left">
        <IconButton
          label="Open navigation"
          icon={<List />}
          className="crm-hide-lg-up"
          aria-expanded={mobileNavOpen}
          onClick={() => {
            const next = !mobileNavOpen;
            setMobileNavOpen(next);
            // Drawer always uses the full labeled menu — never the desktop icon rail.
            if (next) setSidebarCollapsed(false);
          }}
        />
        <IconButton
          label={sidebarHidden ? 'Show sidebar' : 'Hide sidebar'}
          icon={<List />}
          className="crm-header__sidebar-toggle"
          aria-pressed={sidebarHidden}
          onClick={toggleSidebarHidden}
        />
      </div>
      {can(permissions, 'lead:view') ? <GlobalSearch /> : <span className="crm-header__spacer" />}
      <div className="crm-header__right">
        <HealthIndicator />
        <NotificationBell />
        <UserMenu />
      </div>
    </header>
  );
}
