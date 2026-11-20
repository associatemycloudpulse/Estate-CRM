import { Inbox } from 'react-bootstrap-icons';
import './EmptyState.css';

/**
 * Centred icon + title + description + optional action. Used for "nothing
 * here yet" and, through ErrorState, for failures.
 *
 * @param {{ title: string, description?: import('react').ReactNode, icon?: import('react').ReactNode, tone?: string, action?: import('react').ReactNode, compact?: boolean, role?: string }} props
 */
export function EmptyState({ title, description, icon = <Inbox />, tone = 'neutral', action, compact = false, role, className = '' }) {
  return (
    <div className={`crm-state ${compact ? 'crm-state--compact' : ''} ${className}`} role={role}>
      <span className="crm-state__icon" data-tone={tone} aria-hidden="true">
        {icon}
      </span>
      <p className="crm-state__title">{title}</p>
      {description ? <p className="crm-state__description">{description}</p> : null}
      {action ? <div className="crm-state__actions">{action}</div> : null}
    </div>
  );
}
