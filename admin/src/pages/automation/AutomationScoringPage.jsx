import { useState } from 'react';
import Card from 'react-bootstrap/Card';
import { Button, ErrorState, Input, LoadingSkeleton, PageHeader } from '@/components/ui';
import { AutomationNav } from '@/features/automation/components/AutomationNav';
import { useSaveScoringConfig, useScoringConfig } from '@/features/automation/hooks/useAutomation';
import { useNotice } from '@/hooks/useNotice';
import { can } from '@/lib/permissions/can';
import { useAuthStore } from '@/store/auth.store';
import './AutomationPages.css';

/** Which factors count towards the lead score and how much. The score stays advisory whatever is set here. */
export function AutomationScoringPage() {
  const config = useScoringConfig();
  const data = config.data?.data;
  return (
    <div className="crm-stack crm-stack--lg">
      <PageHeader title="Lead scoring" subtitle="Choose what counts towards the advisory lead score." />
      <AutomationNav />
      {config.isError ? <ErrorState error={config.error} onRetry={() => config.refetch()} /> : !data ? <LoadingSkeleton label="Loading scoring settings" /> : <ScoringForm data={data} />}
    </div>
  );
}

function ScoringForm({ data }) {
  const permissions = useAuthStore((s) => s.permissions);
  const canManage = can(permissions, 'automation:manage');
  const { show } = useNotice();
  const save = useSaveScoringConfig();
  const [form, setForm] = useState({ weights: Object.fromEntries(data.factors.map((f) => [f.key, String(f.weight)])), mediumMin: String(data.mediumMin), highMin: String(data.highMin) });
  const [error, setError] = useState('');

  async function submit(e) {
    e.preventDefault();
    setError('');
    try {
      await save.mutateAsync({
        weights: Object.fromEntries(Object.entries(form.weights).map(([k, v]) => [k, Number(v)])),
        mediumMin: Number(form.mediumMin),
        highMin: Number(form.highMin),
      });
      show('Lead scoring settings saved. Scores are recalculated as leads are opened.');
    } catch (err) {
      setError(err.details?.[0]?.message ?? err.message);
    }
  }

  const factors = data.factors;
  const total = Object.values(form.weights).reduce((n, v) => n + (Number(v) || 0), 0);

  return (
    <>
      {(
        <Card body>
          <form onSubmit={submit} className="crm-stack crm-stack--lg" noValidate>
            <p className="crm-muted crm-flush">
              The score only advises. It never changes a lead's pipeline stage or its Hot / Warm / Cold priority. A weight of 0 switches a factor off; weights are relative, so they do not have to add up to 100.
            </p>
            <div className="crm-grid crm-grid--lg">
              {factors.map((f) => (
                <div key={f.key} className="crm-col-sm-6 crm-col-lg-4">
                  <Input
                    label={f.label}
                    help={f.help}
                    type="number"
                    min={0}
                    max={100}
                    value={form.weights[f.key]}
                    disabled={!canManage}
                    onChange={(e) => setForm((s) => ({ ...s, weights: { ...s.weights, [f.key]: e.target.value } }))}
                  />
                </div>
              ))}
            </div>
            <div className="crm-grid crm-grid--lg">
              <div className="crm-col-sm-6">
                <Input label="Medium score from" help="A score at or above this is Medium." type="number" min={1} max={99} value={form.mediumMin} disabled={!canManage} onChange={(e) => setForm((s) => ({ ...s, mediumMin: e.target.value }))} />
              </div>
              <div className="crm-col-sm-6">
                <Input label="High score from" help="A score at or above this is High." type="number" min={2} max={100} value={form.highMin} disabled={!canManage} onChange={(e) => setForm((s) => ({ ...s, highMin: e.target.value }))} />
              </div>
            </div>
            <p className="crm-small crm-muted crm-flush">Total weight: {total}</p>
            {error ? <div className="alert alert-danger crm-flush" role="alert">{error}</div> : null}
            {canManage ? (
              <div className="crm-form-actions">
                <Button type="submit" variant="primary" loading={save.isPending}>Save settings</Button>
              </div>
            ) : (
              <div className="alert alert-info crm-flush" role="status">View-only. Ask an administrator to change these.</div>
            )}
          </form>
        </Card>
      )}
    </>
  );
}
