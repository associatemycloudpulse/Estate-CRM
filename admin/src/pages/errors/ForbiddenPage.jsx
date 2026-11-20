import { Link } from 'react-router-dom';
import { ErrorState } from '@/components/ui/ErrorState';
import { Button } from '@/components/ui/Button';
import { ROUTES } from '@/constants/routePaths';

export function ForbiddenPage() {
  return (
    <ErrorState
      kind="forbidden"
      action={
        <Button as={Link} to={ROUTES.dashboard} variant="primary">
          Back to dashboard
        </Button>
      }
    />
  );
}
