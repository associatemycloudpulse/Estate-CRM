import Dropdown from 'react-bootstrap/Dropdown';
import { useHealth } from '@/features/health/hooks/useHealth';
import { formatTimeOfDay } from '@/lib/utils/format';
import './HealthIndicator.css';

const SHORT = { checking: 'Checking', online: 'Online', degraded: 'Degraded', offline: 'Offline' };

function formatUptime(seconds) {
  if (seconds == null) return '—';
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`;
  return `${Math.floor(seconds / 86_400)}d ${Math.floor((seconds % 86_400) / 3600)}h`;
}

/** Header status pill. Click it for the details (database, response time, uptime) and a re-check button. */
export function HealthIndicator() {
  const health = useHealth();
  return (
    <Dropdown align="end">
      <Dropdown.Toggle as="button" type="button" className="crm-health" data-state={health.status} aria-label={`System status: ${health.label}`} bsPrefix="crm-health-toggle">
        <span className="crm-health__dot" aria-hidden="true" />
        <span className="crm-health__text">{SHORT[health.status]}</span>
      </Dropdown.Toggle>
      <Dropdown.Menu className="crm-health__panel" popperConfig={{ modifiers: [{ name: 'offset', options: { offset: [0, 10] } }] }}>
        <div className="crm-health__title" role="status">
          <span className="crm-health__dot" data-state={health.status} aria-hidden="true" />
          {health.label}
        </div>
        <div className="crm-health__row">
          <span className="crm-muted">API</span>
          <span>{health.status === 'offline' ? 'Unreachable' : health.status === 'checking' ? '…' : 'Running'}</span>
        </div>
        <div className="crm-health__row">
          <span className="crm-muted">Database</span>
          <span>{health.status === 'online' ? 'Connected' : health.status === 'checking' ? '…' : 'Not available'}</span>
        </div>
        <div className="crm-health__row">
          <span className="crm-muted">Response time</span>
          <span>{health.latencyMs != null ? `${health.latencyMs} ms` : '—'}</span>
        </div>
        <div className="crm-health__row">
          <span className="crm-muted">API uptime</span>
          <span>{formatUptime(health.uptimeSeconds)}</span>
        </div>
        <div className="crm-health__row">
          <span className="crm-muted">Checked</span>
          <span>{health.checkedAt ? formatTimeOfDay(health.checkedAt) : '—'}</span>
        </div>
        <button type="button" className="btn btn-sm btn-outline-secondary crm-mt-2 crm-block" onClick={() => health.refetch()} disabled={health.isFetching}>
          {health.isFetching ? 'Checking…' : 'Check again'}
        </button>
      </Dropdown.Menu>
    </Dropdown>
  );
}
