import ProgressBar from 'react-bootstrap/ProgressBar';
import { workloadLabel } from '@/features/agents/agentFormat';

/** Open leads against capacity. With no limit set only the number is shown. */
export function WorkloadBar({ workload }) {
  if (!workload) return <span className="crm-muted">—</span>;
  const percent = workload.utilization;
  return (
    <div style={{ minWidth: 120 }}>
      <div className="crm-small">{workloadLabel(workload)}</div>
      {percent != null ? (
        <ProgressBar
          now={Math.min(percent, 100)}
          variant={percent >= 100 ? 'danger' : percent >= 80 ? 'warning' : 'success'}
          style={{ height: 6 }}
          aria-label={`Workload ${percent}%`}
        />
      ) : null}
    </div>
  );
}
