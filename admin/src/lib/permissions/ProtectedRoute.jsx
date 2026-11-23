import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton';
import { ROUTES } from '@/constants/routePaths';
import { can, canAny } from '@/lib/permissions/can';
import { safeReturnPath } from '@/lib/permissions/returnPath';
import { useAuthStore } from '@/store/auth.store';

/**
 * Route guard: waits for the session to load, sends anonymous users to /login, and sends users lacking the
 * permission to /403. This is for UX only; the API checks the same permission on every request.
 */
export function ProtectedRoute({ permission, anyPermission, superAdminOnly = false, children }) {
  const status = useAuthStore((s) => s.status);
  const permissions = useAuthStore((s) => s.permissions);
  const roleKey = useAuthStore((s) => s.user?.roleKey);
  const location = useLocation();

  if (status === 'idle' || status === 'loading') {
    return (
      <div className="crm-pad-lg">
        <LoadingSkeleton count={4} />
      </div>
    );
  }

  // The server ended a session that was in use: explain it, and remember the page so sign-in can return to it.
  if (status === 'expired') {
    return <Navigate to={ROUTES.sessionExpired} replace state={{ from: `${location.pathname}${location.search}` }} />;
  }

  if (status !== 'authenticated') {
    return <Navigate to={ROUTES.login} replace state={{ from: location.pathname }} />;
  }

  if (superAdminOnly && roleKey !== 'super_admin') return <Navigate to={ROUTES.forbidden} replace />;

  if ((permission && !can(permissions, permission)) || (anyPermission && !canAny(permissions, anyPermission))) {
    return <Navigate to={ROUTES.forbidden} replace />;
  }

  return children ?? <Outlet />;
}

/**
 * Screens for people who are not signed in. A signed-in user is sent on: to the page they were trying to reach
 * (the sign-in page carries it in `state.from`), otherwise to the dashboard.
 */
export function GuestRoute({ children }) {
  const status = useAuthStore((s) => s.status);
  const location = useLocation();

  // While the session is being restored the sign-in page is shown at once instead of a skeleton: a slow or sleeping server
  // would otherwise leave the page blank. If the session does come back, the user is sent on a moment later.

  if (status === 'authenticated') {
    return <Navigate to={safeReturnPath(location.state?.from)} replace />;
  }

  return children ?? <Outlet />;
}
