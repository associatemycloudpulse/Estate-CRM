import { Link } from 'react-router-dom';
import { Button, ErrorState } from '@/components/ui';
import { ROUTES } from '@/constants/routePaths';

/** A campaign that could not be opened. A missing one cannot be retried, so it leads back to the list instead. */
export function CampaignLoadError({ error, onRetry }) {
  if (error?.status !== 404) return <ErrorState onRetry={onRetry} />;
  return (
    <ErrorState
      title="Campaign not found"
      description="It may have been deleted, or the link is old."
      action={
        <Button as={Link} to={ROUTES.campaigns} variant="primary">
          Back to campaigns
        </Button>
      }
    />
  );
}
