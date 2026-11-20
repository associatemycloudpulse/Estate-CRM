/**
 * Wrapper for unauthenticated screens (login / forgot / reset / verify).
 * Map: `features/auth/README.md`
 */
import { Outlet } from 'react-router-dom';
import './AuthLayout.css';

export function AuthLayout() {
  return (
    <div className="crm-auth-layout">
      <div className="crm-auth-layout__panel">
        <p className="crm-caption crm-auth__eyebrow crm-auth__brand">
          <img src="/icons/icon-64.png" srcSet="/icons/icon-64.png 1x, /icons/icon-128.png 2x" width="32" height="32" alt="" aria-hidden="true" />
          <span>Estate CRM</span>
        </p>
        <Outlet />
      </div>
    </div>
  );
}
