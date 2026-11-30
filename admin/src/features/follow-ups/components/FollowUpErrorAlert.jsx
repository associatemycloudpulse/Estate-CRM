import { Link } from 'react-router-dom';
import { followUpDetailPath } from '@/constants/routePaths';

/** The form-level error of a follow-up form. For a duplicate it links to the task that already exists. */
export function FollowUpErrorAlert({ errors, className = '', onOpen }) {
  if (!errors._form) return null;
  return (
    <div className={`alert alert-danger ${className}`.trim()} role="alert">
      {errors._form}
      {errors._existingFollowUpId ? (
        <>
          {' '}
          <Link className="alert-link" to={followUpDetailPath(errors._existingFollowUpId)} onClick={onOpen}>
            Open the existing task
          </Link>
        </>
      ) : null}
    </div>
  );
}
