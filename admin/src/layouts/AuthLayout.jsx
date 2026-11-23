/**
 * Wrapper for unauthenticated screens (login / forgot / reset / verify).
 * Centered form over a lightly blurred property hero.
 * Map: `features/auth/README.md`
 */
import { Outlet } from 'react-router-dom';
import './AuthLayout.css';

export function AuthLayout() {
  return (
    <div className="crm-auth-layout">
      <div className="crm-auth-layout__hero" aria-hidden="true">
        <img
          className="crm-auth-layout__hero-img"
          src="/images/auth-hero.jpg?v=3"
          alt=""
          decoding="async"
        />
        <div className="crm-auth-layout__hero-veil" />
      </div>

      <main className="crm-auth-layout__stage">
        <div className="crm-auth-layout__panel">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
