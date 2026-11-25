import { useEffect } from 'react';
import { ArrowLeft } from 'react-bootstrap-icons';
import { useLocation, useNavigate } from 'react-router-dom';
import { fallbackBackPath, hasBackTarget, hasInAppHistory, rememberLocation } from '@/lib/navigation/backTarget';
import './GlobalBackButton.css';

/**
 * One Back button for every page, shown at the top-left of the page content before the breadcrumbs.
 * - With earlier in-app history it goes back one step (browser Back), so filters, page numbers and scroll state are kept.
 * - Without it (the page was opened by URL, bookmark or refresh into a new tab) it goes to the nearest parent page.
 * - Unsaved changes are handled by UnsavedChangesGuard, which sees this navigation like any other.
 * Desktop shows the arrow and "Back"; on narrow screens only the arrow shows and the label stays for screen readers.
 */
export function GlobalBackButton() {
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    rememberLocation(location);
  }, [location]);

  if (!hasBackTarget(location.pathname)) return null;

  function goBack() {
    if (hasInAppHistory()) navigate(-1);
    else navigate(fallbackBackPath(location.pathname), { replace: true });
  }

  return (
    <button type="button" className="crm-back" onClick={goBack} aria-label="Back">
      <ArrowLeft aria-hidden="true" className="crm-back__icon" />
      <span className="crm-back__text">Back</span>
    </button>
  );
}
