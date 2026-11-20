import { useState } from 'react';
import Table from 'react-bootstrap/Table';
import { Button, EmptyState, ErrorState, LoadingSkeleton, PageHeader } from '@/components/ui';
import { RangeFilter, lastDays, rangeIsValid } from '@/features/reports/components/RangeFilter';
import { useAgentPerformance } from '@/features/reports/hooks/useReports';
import { downloadFile } from '@/lib/api/download';
import { toQueryString } from '@/lib/api/query';

const minutes = (m) => (m == null ? '—' : m < 60 ? `${m} min` : `${(m / 60).toFixed(1)} h`);

export function AgentPerformancePage() {
  const [range, setRange] = useState(() => lastDays(30));
  const [exportError, setExportError] = useState('');
  const valid = rangeIsValid(range);
  const performance = useAgentPerformance({ from: range.from, to: range.to }, { enabled: valid });

  async function handleExport() {
    setExportError('');
    try {
      await downloadFile(`/reports/agents${toQueryString({ from: range.from, to: range.to, format: 'csv' })}`, 'agent-performance.csv');
    } catch (error) {
      setExportError(error.message);
    }
  }

  let body;
  if (!valid) body = null;
  else if (performance.isLoading) body = <LoadingSkeleton variant="table" count={5} columns={8} label="Loading agent performance" />;
  else if (performance.isError) {
    body = (
      <ErrorState
        kind={performance.error?.status === 403 ? 'forbidden' : 'error'}
        onRetry={() => performance.refetch()}
        retrying={performance.isFetching}
      />
    );
  } else if (!performance.data.data.agents.length) {
    body = <EmptyState title="No assigned leads in this period" description="Agent results appear once leads are assigned." />;
  } else {
    body = (
      <div className="table-responsive">
        <Table hover className="crm-table">
          <thead>
            <tr>
              <th scope="col">Agent</th>
              <th scope="col" className="crm-center">Leads</th>
              <th scope="col" className="crm-center">Contacted</th>
              <th scope="col" className="crm-center">Open</th>
              <th scope="col" className="crm-center">Won</th>
              <th scope="col" className="crm-center">Lost</th>
              <th scope="col" className="crm-center">Conversion</th>
              <th scope="col" className="crm-center">First response</th>
              <th scope="col" className="crm-center">Follow-ups done</th>
              <th scope="col" className="crm-center">Overdue now</th>
            </tr>
          </thead>
          <tbody>
            {performance.data.data.agents.map((a) => (
              <tr key={a.userId}>
                <td>
                  <div className="crm-strong">{a.name}</div>
                  {a.teamName ? <div className="crm-small crm-muted">{a.teamName}</div> : null}
                </td>
                <td className="crm-center">{a.leads}</td>
                <td className="crm-center">{a.contacted}</td>
                <td className="crm-center">{a.open}</td>
                <td className="crm-center">{a.won}</td>
                <td className="crm-center">{a.lost}</td>
                <td className="crm-center">{a.conversionRate}%</td>
                <td className="crm-center">{minutes(a.avgFirstResponseMinutes)}</td>
                <td className="crm-center">{a.followUpsCompleted}</td>
                <td className={`crm-center ${a.followUpsOverdue ? 'crm-danger crm-strong' : ''}`}>{a.followUpsOverdue}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      </div>
    );
  }

  return (
    <div className="crm-stack crm-stack--lg">
      <PageHeader
        title="Agent performance"
        subtitle="Results for leads created in the selected period."
        actions={<Button onClick={handleExport} disabled={!valid}>Download CSV</Button>}
      />
      <RangeFilter value={range} onChange={setRange} />
      {exportError ? (
        <div className="alert alert-danger crm-flush" role="alert">
          {exportError}
        </div>
      ) : null}
      {body}
    </div>
  );
}
