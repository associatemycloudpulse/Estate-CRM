import { useId, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ChevronDown, ChevronLeft, ChevronRight } from 'react-bootstrap-icons';
import { ROUTES } from '@/constants/routePaths';
import { SIDEBAR_GROUPS } from '@/constants/sidebarItems';
import { useCompanyLogo } from '@/features/settings/hooks/useSettings';
import { can, canAny } from '@/lib/permissions/can';
import { useAuthStore } from '@/store/auth.store';
import { useUiStore } from '@/store/ui.store';
import './Sidebar.css';

function pathMatches(to, pathname, end = false) {
  if (pathname === to) return true;
  if (end || to === '/') return false;
  return pathname.startsWith(`${to}/`);
}

/** True when this nav item should look selected for the current path. */
function linkIsActive(item, pathname) {
  if (item.inactiveWhen?.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))) {
    return false;
  }
  return pathMatches(item.to, pathname, item.end);
}

function groupHasActiveItem(group, pathname) {
  return group.items.some((item) => linkIsActive(item, pathname));
}

/** Primary navigation. Groups fold so the rail stays short; the active page's group stays open. */
export function Sidebar() {
  const location = useLocation();
  const baseId = useId();
  const collapsed = useUiStore((s) => s.sidebarCollapsed);
  const toggleSidebar = useUiStore((s) => s.toggleSidebar);
  const mobileNavOpen = useUiStore((s) => s.mobileNavOpen);
  const setMobileNavOpen = useUiStore((s) => s.setMobileNavOpen);
  const permissions = useAuthStore((s) => s.permissions);
  const logo = useCompanyLogo().data; // the company's own logo, when it has uploaded one
  const isSuperAdmin = useAuthStore((s) => s.user?.roleKey) === 'super_admin';
  const leadsTeam = useAuthStore((s) => s.ledTeams.length > 0);
  const visible = (item) => {
    if (item.superAdminOnly) return isSuperAdmin; // the Super Admin console is for that role alone
    if (item.leaderOnly) return leadsTeam; // shown to whoever is a team's leader, whatever their role
    return !item.permission || (item.any ? canAny(permissions, item.permission) : can(permissions, item.permission));
  };

  const groups = useMemo(
    () =>
      SIDEBAR_GROUPS.map((group) => ({ ...group, items: group.items.filter(visible) })).filter((group) => group.items.length > 0),
    // permissions identity changes on login/logout; that is the intentional dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- visible closes over permissions
    [permissions, isSuperAdmin, leadsTeam],
  );

  const activeGroupId = groups.find((group) => groupHasActiveItem(group, location.pathname))?.id ?? groups[0]?.id;
  const [openIds, setOpenIds] = useState(() => new Set(activeGroupId ? [activeGroupId] : []));

  // Keep the section that owns the current page open after navigation. Adjusted while rendering (not in an effect):
  // when the page's section changes, open it once; the person can still fold it afterwards.
  const [seenGroupId, setSeenGroupId] = useState(activeGroupId);
  if (seenGroupId !== activeGroupId) {
    setSeenGroupId(activeGroupId);
    if (activeGroupId) {
      setOpenIds((current) => {
        if (current.has(activeGroupId)) return current;
        const next = new Set(current);
        next.add(activeGroupId);
        return next;
      });
    }
  }

  // After a section opens, scroll the sidebar just enough to show all of its links (e.g. Settings at the bottom).
  function revealList(listId) {
    requestAnimationFrame(() => {
      document.getElementById(listId)?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
    });
  }

  function toggleGroup(id, listId) {
    if (!openIds.has(id)) revealList(listId);
    setOpenIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <aside
      className={`crm-sidebar ${collapsed ? 'crm-sidebar--collapsed' : ''} ${mobileNavOpen ? 'is-open' : ''}`}
      aria-label="Primary"
    >
      <div className="crm-sidebar__top">
        <Link to={ROUTES.dashboard} className="crm-sidebar__brand" aria-label="Estate CRM, go to dashboard" onClick={() => setMobileNavOpen(false)}>
          <img
            className="crm-sidebar__mark"
            src={logo || '/icons/icon-64.png'}
            srcSet={logo ? undefined : '/icons/icon-64.png 1x, /icons/icon-128.png 2x'}
            width="32"
            height="32"
            alt=""
            aria-hidden="true"
          />
          <span className="crm-sidebar__name">Estate CRM</span>
        </Link>
        <button
          type="button"
          className="crm-sidebar__collapse"
          aria-pressed={collapsed}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          onClick={toggleSidebar}
        >
          <span className="crm-sidebar__collapse-icon" aria-hidden="true">
            {collapsed ? <ChevronRight /> : <ChevronLeft />}
          </span>
        </button>
      </div>
      <nav className="crm-sidebar__nav">
        {groups.map((group) => {
          const open = collapsed || openIds.has(group.id);
          const listId = `${baseId}-${group.id}`;
          return (
            <div key={group.id} className={`crm-sidebar__group${open ? ' is-open' : ''}`}>
              {!collapsed ? (
                <button
                  type="button"
                  className="crm-sidebar__toggle"
                  aria-expanded={open}
                  aria-controls={listId}
                  onClick={() => toggleGroup(group.id, listId)}
                >
                  <h2 className="crm-sidebar__heading">{group.label}</h2>
                  <ChevronDown aria-hidden="true" className={`crm-sidebar__chevron${open ? ' is-open' : ''}`} />
                </button>
              ) : null}
              <ul id={listId} className="crm-sidebar__list" hidden={!open || undefined}>
                {group.items.map((item) => {
                  const active = linkIsActive(item, location.pathname);
                  return (
                    <li key={item.to}>
                      <Link
                        to={item.to}
                        className={`crm-sidebar__link ${active ? 'is-active' : ''}`}
                        title={item.label}
                        aria-current={active ? 'page' : undefined}
                        onClick={() => setMobileNavOpen(false)}
                      >
                        {item.icon ? <item.icon className="crm-sidebar__icon" aria-hidden="true" /> : null}
                        <span className="crm-sidebar__label">{item.label}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </nav>
    </aside>
  );
}
