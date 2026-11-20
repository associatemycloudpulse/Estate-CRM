import { Link } from 'react-router-dom';
import { EmptyState } from '@/components/ui/EmptyState';
import { Button } from '@/components/ui/Button';
import { ROUTES } from '@/constants/routePaths';

export function NotFoundPage() {
  return (
    <EmptyState
      title="Page not found"
      description="That URL is not part of Estate CRM."
      action={
        <Button as={Link} to={ROUTES.dashboard} variant="primary">
          Back to dashboard
        </Button>
      }
    />
  );
}
