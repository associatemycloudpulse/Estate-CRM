import { useContext, useEffect, useRef } from 'react';
import { UNSAFE_DataRouterContext, useBlocker } from 'react-router-dom';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { shouldWarnBeforeLeaving, useUnsavedStore } from '@/store/unsaved.store';

export const UNSAVED_MESSAGE = 'You have unsaved changes. Are you sure you want to leave?';

/** Browser refresh, tab close and typed URLs: the browser shows its own "leave site?" prompt. */
function useBeforeUnloadWarning() {
  useEffect(() => {
    function onBeforeUnload(event) {
      if (!shouldWarnBeforeLeaving()) return;
      event.preventDefault();
      event.returnValue = '';
    }
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);
}

/** Needs the data router (useBlocker). Stops in-app navigation to another page, including browser Back and Forward. */
function RouteBlocker() {
  const blocker = useBlocker(({ currentLocation, nextLocation }) => currentLocation.pathname !== nextLocation.pathname && shouldWarnBeforeLeaving());
  const leaving = useRef(false);
  if (blocker.state !== 'blocked') return null;
  return (
    <ConfirmDialog
      title="Unsaved changes"
      description={UNSAVED_MESSAGE}
      confirmText="Leave"
      cancelText="Stay"
      danger
      onConfirm={() => {
        leaving.current = true;
        blocker.proceed();
      }}
      onClose={() => {
        if (!leaving.current) blocker.reset();
        leaving.current = false;
      }}
    />
  );
}

/** Mounted once in the app shell. Asks "Stay or Leave" only when a form on the page really has unsaved changes. */
export function UnsavedChangesGuard() {
  useUnsavedStore((s) => Object.keys(s.dirty).length); // re-render so the blocker sees the latest state
  useBeforeUnloadWarning();
  const hasDataRouter = useContext(UNSAFE_DataRouterContext) != null;
  return hasDataRouter ? <RouteBlocker /> : null;
}
