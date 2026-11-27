import { useHealth } from '@/features/health/hooks/useHealth';
import './HealthIndicator.css';

const SHORT = { checking: 'Checking', online: 'Online', degraded: 'Degraded', offline: 'Offline' };

/** Header status pill: "Online" while the API and database answer, otherwise what is wrong. Display only. */
export function HealthIndicator() {
  const health = useHealth();
  return (
    <span className="crm-health" data-state={health.status} role="status" aria-label={`System status: ${health.label}`}>
      <span className="crm-health__dot" aria-hidden="true" />
      <span className="crm-health__text">{SHORT[health.status]}</span>
    </span>
  );
}
