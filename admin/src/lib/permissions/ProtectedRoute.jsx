import { useState } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { ErrorState } from '@/components/ui/ErrorState';
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton';
import { ROUTES } from '@/constants/routePaths';
import { can, canAny, leadEntryBlocked } from '@/lib/permissions/can';
import { retryRestoreSession } from '@/lib/auth/session';
import { safeReturnPath } from '@/lib/permissions/returnPath';
import { useAuthStore } from '@/store/auth.store';

/**
 * Route guard: waits for the session to load, sends anonymous users to /login, and sends users lacking the
 * permission to /403. This is for UX only; the API checks the same permission on every request.
 */
export function ProtectedRoute({ permission, anyPermission, superAdminOnly = false, leadEntry = false, teamLeader = false, children }) {
  const leadsTeam = useAuthStore((s) => s.ledTeams.length > 0);
  const status = useAuthStore((s) => s.status);
  const permissions = useAuthStore((s) => s.permissions);
  const roleKey = useAuthStore((s) => s.user?.roleKey);
  const access = useAuthStore((s) => s.access);
  const signedOut = useAuthStore((s) => s.signedOut);
  const location = useLocation();
  const [retrying, setRetrying] = useState(false);
  // The page they were on, with its query string and #hash, so signing in again brings them back to exactly the same place.
  const here = `${location.pathname}${location.search}${location.hash}`;

  if (status === 'idle' || status === 'loading') {
    return (
      <div className="crm-pad-lg">
        <LoadingSkeleton count={4} />
      </div>
    );
  }

  // The server ended a session that was in use: explain it, and remember the page so sign-in can return to it.
  if (status === 'expired') {
    return <Navigate to={ROUTES.sessionExpired} replace state={{ from: here }} />;
  }

  // The server could not be reached while restoring the session (offline, waking up, a 5xx). That is not a sign-out, so the
  // person stays on this URL and can retry. Nothing protected is shown without a verified session.
  if (status === 'unavailable') {
    return (
      <div className="crm-pad-lg">
        <ErrorState
          kind="offline"
          title="Cannot reach the server"
          description="Your session is not lost. Check your connection and try again."
          retrying={retrying}
          onRetry={async () => {
            setRetrying(true);
            try {
              await retryRestoreSession();
            } finally {
              setRetrying(false);
            }
          }}
        />
      </div>
    );
  }

  if (status !== 'authenticated') {
    // After a deliberate sign-out the next person, who may be someone else, must not be sent to this page.
    return <Navigate to={ROUTES.login} replace state={signedOut ? undefined : { from: here }} />;
  }

  if (superAdminOnly && roleKey !== 'super_admin') return <Navigate to={ROUTES.forbidden} replace />;
  if (leadEntry && leadEntryBlocked(roleKey, access)) return <Navigate to={ROUTES.forbidden} replace />;
  if (teamLeader && !leadsTeam) return <Navigate to={ROUTES.forbidden} replace />;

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
  const switchedUser = useAuthStore((s) => s.switchedUser);
  const location = useLocation();

  // While the session is being restored the sign-in page is shown at once instead of a skeleton: a slow or sleeping server
  // would otherwise leave the page blank. If the session does come back, the user is sent on a moment later.

  if (status === 'authenticated') {
    return <Navigate to={safeReturnPath(location.state?.from, { switchedUser })} replace />;
  }

  return children ?? <Outlet />;
}
