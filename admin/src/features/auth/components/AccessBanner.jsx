import { ExclamationTriangle } from 'react-bootstrap-icons';
import { useAuthStore } from '@/store/auth.store';

/**
 * Tells a person when the Super Admin has limited their access, so a missing button or a refused action is explained
 * instead of looking like a fault. Nothing is shown for people who are not restricted.
 */
export function AccessBanner() {
  const access = useAuthStore((s) => s.access);
  if (!access?.restricted) return null;

  const parts = [];
  if (access.readOnly) parts.push('Your account is read-only: you can look but not change anything.');
  if (access.deniedPermissions?.length) {
    parts.push(`${access.deniedPermissions.length} of your permissions were removed.`);
  }
  if (access.disabledModules?.length) {
    parts.push(`${access.disabledModules.length} module${access.disabledModules.length === 1 ? ' is' : 's are'} switched off for your company.`);
  }

  return (
    <div className="alert alert-warning crm-flush crm-access-banner" role="status" aria-label="Access restricted">
      <ExclamationTriangle aria-hidden="true" className="crm-me-2" />
      <strong>Your access is limited by the Super Admin.</strong> {parts.join(' ')}
      {access.reason ? <> Reason: {access.reason}</> : null}
    </div>
  );
}
