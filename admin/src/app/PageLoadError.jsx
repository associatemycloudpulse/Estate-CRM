import { ErrorState } from '@/components/ui/ErrorState';

/** Shown instead of a screen that could not be downloaded or that crashed while rendering. */
export function PageLoadError() {
  return (
    <div className="crm-pad-lg">
      <ErrorState
        title="This page could not be loaded"
        description="Check your connection and try again."
        onRetry={() => window.location.reload()}
      />
    </div>
  );
}
