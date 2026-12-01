import { useState } from 'react';
import Card from 'react-bootstrap/Card';
import Form from 'react-bootstrap/Form';
import { BarChart, CheckCircle, GraphUp, Trophy } from 'react-bootstrap-icons';
import { Button, ErrorState, Input, LoadingSkeleton, PageHeader, StatTiles } from '@/components/ui';
import { AutomationNav } from '@/features/automation/components/AutomationNav';
import { useSaveScoringConfig, useScoringConfig } from '@/features/automation/hooks/useAutomation';
import { useNotice } from '@/hooks/useNotice';
import { can } from '@/lib/permissions/can';
import { scrollToTop } from '@/lib/ui/scrollToSection';
import { useAuthStore } from '@/store/auth.store';
import './AutomationPages.css';
import './AutomationScoringPage.css';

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

/** The form fields (as text) for the saved settings. */
const formFrom = (data) => ({
  weights: Object.fromEntries(data.factors.map((f) => [f.key, String(f.weight)])),
  mediumMin: String(data.mediumMin),
  highMin: String(data.highMin),
});

function ScoringForm({ data }) {
  const permissions = useAuthStore((s) => s.permissions);
  const canManage = can(permissions, 'automation:manage');
  const { show } = useNotice();
  const save = useSaveScoringConfig();
  const [form, setForm] = useState(() => formFrom(data));
  const [error, setError] = useState('');

  /** Puts every field back to what is saved. */
  function cancel() {
    setForm(formFrom(data));
    setError('');
  }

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
      scrollToTop(); // Save is at the bottom; the summary of what was saved is at the top
    } catch (err) {
      setError(err.details?.[0]?.message ?? err.message);
    }
  }

  const factors = data.factors;
  const total = Object.values(form.weights).reduce((n, v) => n + (Number(v) || 0), 0);
  const active = factors.filter((f) => Number(form.weights[f.key]) > 0).length;
  const clamp = (v) => Math.min(Math.max(Number(v) || 0, 0), 100);
  const medium = clamp(form.mediumMin);
  const high = Math.max(clamp(form.highMin), medium);
  const bands = [
    ['low', 'Low', 0, medium],
    ['medium', 'Medium', medium, high],
    ['high', 'High', high, 100],
  ];
  const setWeight = (key) => (e) => setForm((s) => ({ ...s, weights: { ...s.weights, [key]: e.target.value } }));

  return (
    <form onSubmit={submit} className="crm-stack crm-stack--lg" noValidate>
      <StatTiles
        label="Scoring summary"
        items={[
          { label: 'Factors in use', value: `${active} of ${factors.length}`, icon: <CheckCircle /> },
          { label: 'Total weight', value: total, icon: <BarChart /> },
          { label: 'Medium from', value: form.mediumMin || '—', icon: <GraphUp />, tone: 'warn' },
          { label: 'High from', value: form.highMin || '—', icon: <Trophy />, tone: 'good' },
        ]}
      />

      <Card body className="crm-stack">
        <h2 className="crm-card-title">What counts towards the score</h2>
        <p className="crm-muted crm-small crm-flush">
          The score only advises. It never changes a lead's pipeline stage or its Hot / Warm / Cold priority. A weight of 0 switches a factor off; weights are relative, so they do not have to add up to 100.
        </p>
        <div className="crm-score__factors">
          {factors.map((f) => {
            const weight = Number(form.weights[f.key]) || 0;
            return (
              <div key={f.key} className={`crm-score__factor${weight > 0 ? '' : ' is-off'}`}>
                <Input label={f.label} help={f.help} type="number" min={0} max={100} value={form.weights[f.key]} disabled={!canManage} onChange={setWeight(f.key)} />
                <Form.Range aria-label={`${f.label} slider`} min={0} max={100} value={clamp(weight)} disabled={!canManage} onChange={setWeight(f.key)} />
                <span className="crm-score__share">{weight > 0 && total > 0 ? `${Math.round((weight / total) * 100)}% of the score` : 'Switched off'}</span>
              </div>
            );
          })}
        </div>
      </Card>

      <Card body className="crm-stack">
        <h2 className="crm-card-title">Score bands</h2>
        <div className="crm-score__bands" role="img" aria-label={`Low below ${medium}, medium from ${medium}, high from ${high}`}>
          {bands.map(([key, name, from, to]) => (
            <span key={key} className={`crm-score__band crm-score__band--${key}`} style={{ width: `${to - from}%` }}>
              {name}
            </span>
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
      </Card>

      {error ? <div className="alert alert-danger crm-flush" role="alert">{error}</div> : null}
      {canManage ? (
        <div className="crm-form-actions">
          <Button type="submit" variant="primary" loading={save.isPending}>Save settings</Button>
          <Button disabled={save.isPending} onClick={cancel}>Cancel</Button>
        </div>
      ) : (
        <div className="alert alert-info crm-flush" role="status">View-only. Ask an administrator to change these.</div>
      )}
    </form>
  );
}
