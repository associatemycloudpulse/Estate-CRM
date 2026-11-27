import { forwardRef } from 'react';
import Dropdown from 'react-bootstrap/Dropdown';
import { BoxArrowRight, ChevronDown, Moon, Person, Sun } from 'react-bootstrap-icons';
import { Link } from 'react-router-dom';
import { FloatingMenu } from '@/components/ui/FloatingMenu';
import { ROUTES } from '@/constants/routePaths';
import { UserAvatar } from '@/features/auth/components/UserAvatar';
import { logout } from '@/lib/auth/session';
import { useAuthStore } from '@/store/auth.store';
import { useUiStore } from '@/store/ui.store';
import { PALETTES } from '@/theme/tokens';
import { CUSTOM_PALETTE_ID, resolveCustomColors, resolveTheme } from '@/theme/customTheme';
import './UserMenus.css';

/** Soft header chip: avatar + name (+ role) + chevron. */
const UserMenuToggle = forwardRef(function UserMenuToggle({ user, name, role, onClick, ...rest }, ref) {
  return (
    <button type="button" {...rest} ref={ref} className="crm-user-menu__toggle" onClick={onClick}>
      <UserAvatar user={user} size="1.75rem" className="crm-user-menu__avatar" />
      <span className="crm-user-menu__copy">
        <span className="crm-user-menu__name">{name}</span>
        {role ? <span className="crm-user-menu__role">{role}</span> : null}
      </span>
      <ChevronDown className="crm-user-menu__caret" aria-hidden="true" />
    </button>
  );
});


/**
 * Colour theme controls: three palettes and a light / dark switch.
 * Used on Profile settings (not the header).
 */
export function ThemeSwitcher({ className = '' }) {
  const themeId = useUiStore((s) => s.themeId);
  const setPalette = useUiStore((s) => s.setPalette);
  const toggleMode = useUiStore((s) => s.toggleMode);
  const customColors = useUiStore((s) => s.customColors);
  const current = resolveTheme(themeId, customColors);
  const dark = current?.mode === 'dark';
  // The custom pill appears once the person has chosen their own colours (or is using them).
  const palettes = customColors || current?.palette === CUSTOM_PALETTE_ID
    ? [...PALETTES, { id: CUSTOM_PALETTE_ID, name: 'Custom', swatch: resolveCustomColors(customColors).accent }]
    : PALETTES;
  return (
    <div className={`crm-theme-switcher ${className}`.trim()}>
      <div role="group" aria-label="Colour theme" className="crm-theme-switcher__palettes">
        {palettes.map((palette) => {
          const active = palette.id === current?.palette;
          return (
            <button
              key={palette.id}
              type="button"
              className={`crm-theme-switcher__pill ${active ? 'is-active' : ''}`}
              aria-pressed={active}
              title={palette.name}
              onClick={() => setPalette(palette.id)}
            >
              <span className="crm-theme-switcher__dot" style={{ background: palette.swatch }} aria-hidden="true" />
              <span className="crm-theme-switcher__name">{palette.name}</span>
            </button>
          );
        })}
      </div>
      <button
        type="button"
        className="crm-theme-switcher__mode"
        aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
        title={dark ? 'Light mode' : 'Dark mode'}
        onClick={toggleMode}
      >
        {dark ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
        <span className="crm-theme-switcher__mode-label">{dark ? 'Light mode' : 'Dark mode'}</span>
      </button>
    </div>
  );
}

/** Header account menu: signed-in name, profile link, and logout. */
export function UserMenu() {
  const user = useAuthStore((s) => s.user);
  const name = user?.name?.trim() || user?.email || 'Account';
  const role = user?.roleName?.trim() || null;

  return (
    <Dropdown align="end" className="crm-user-menu">
      <Dropdown.Toggle
        as={UserMenuToggle}
        id="crm-user-menu"
        user={user}
        name={name}
        role={role}
        aria-label={`Account menu for ${name}`}
      />
      <FloatingMenu className="crm-user-menu__menu">
        <div className="crm-user-menu__summary">
          <UserAvatar user={user} size="2.5rem" />
          <div className="crm-user-menu__summary-text">
            <div className="crm-user-menu__summary-name">{name}</div>
            {role ? <div className="crm-user-menu__summary-role">{role}</div> : null}
            {user?.email ? <div className="crm-user-menu__summary-email">{user.email}</div> : null}
          </div>
        </div>
        <div className="crm-user-menu__actions">
          <Dropdown.Item as={Link} to={ROUTES.profileSettings} className="crm-user-menu__item">
            <Person aria-hidden="true" />
            Profile settings
          </Dropdown.Item>
          <Dropdown.Item onClick={() => logout()} className="crm-user-menu__item crm-user-menu__item--danger">
            <BoxArrowRight aria-hidden="true" />
            Logout
          </Dropdown.Item>
        </div>
      </FloatingMenu>
    </Dropdown>
  );
}

/** @deprecated Prefer UserMenu — kept so older imports keep working. */
export function LogoutButton() {
  return <UserMenu />;
}
