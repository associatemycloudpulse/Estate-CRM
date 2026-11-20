import Card from 'react-bootstrap/Card';
import Form from 'react-bootstrap/Form';
import { Calendar3 } from 'react-bootstrap-icons';
import { Button } from '@/components/ui';
import { PERIOD_TABS } from '@/features/dashboard/dashboardFormat';
import { toIsoDate } from '@/lib/utils/format';
import './DashboardFilters.css';

/**
 * Period tabs, custom dates and agent / team / source filters. Controlled by the page, which keeps them in the URL
 * so a filtered view can be shared or reloaded. Figures update live over the socket and on a short poll — no manual refresh.
 */
export function DashboardFilters({ filters, agents, teams, sources, updatedAt, customProblem, refreshing, onChange, onReset }) {
  const select = (key) => (event) => onChange({ [key]: event.target.value });
  const narrowed = Boolean(filters.ownerId || filters.teamId || filters.sourceId);
  const today = toIsoDate(new Date());

  return (
    <Card body className="crm-dash-filters crm-no-hover">
      <div className="crm-dash-filters__row">
        <div className="crm-dash-filters__period">
          <div role="group" aria-label="Reporting period" className="crm-segmented">
            {PERIOD_TABS.filter((tab) => tab.id !== 'custom').map((tab) => (
              <button
                key={tab.id}
                type="button"
                className={`crm-segmented__item ${filters.period === tab.id ? 'is-active' : ''}`}
                aria-pressed={filters.period === tab.id}
                onClick={() => onChange({ period: tab.id })}
              >
                {tab.label}
              </button>
            ))}
            <button
              type="button"
              className={`crm-segmented__item crm-segmented__item--icon ${filters.period === 'custom' ? 'is-active' : ''}`}
              aria-label="Custom date range"
              aria-pressed={filters.period === 'custom'}
              title="Custom date range"
              onClick={() => onChange({ period: 'custom' })}
            >
              <Calendar3 aria-hidden="true" />
            </button>
          </div>
          {filters.period === 'custom' ? (
            <div className="crm-dash-filters__dates">
              <Form.Control
                type="date"
                aria-label="From date"
                value={filters.from}
                max={filters.to && filters.to < today ? filters.to : today}
                onChange={select('from')}
              />
              <span aria-hidden="true">–</span>
              <Form.Control type="date" aria-label="To date" value={filters.to} min={filters.from || undefined} max={today} onChange={select('to')} />
              {customProblem ? (
                <span className="crm-danger crm-small" role="status">
                  {customProblem}
                </span>
              ) : null}
            </div>
          ) : null}
        </div>
        <div className={`crm-dash-filters__live${refreshing ? ' is-updating' : ''}`} aria-live="polite">
          <span className="crm-dash-filters__live-dot" aria-hidden="true" />
          <span className="crm-small crm-muted" data-testid="dashboard-updated">
            {refreshing
              ? 'Updating…'
              : updatedAt
                ? `Live · updated ${new Date(updatedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`
                : 'Live'}
          </span>
        </div>
      </div>

      <div className="crm-dash-filters__row">
        <div className="crm-dash-filters__selects">
          {agents ? (
            <Form.Select aria-label="Filter by agent" value={filters.ownerId} onChange={select('ownerId')}>
              <option value="">All agents</option>
              {agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </Form.Select>
          ) : null}
          {teams.length ? (
            <Form.Select aria-label="Filter by team" value={filters.teamId} onChange={select('teamId')}>
              <option value="">All teams</option>
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </Form.Select>
          ) : null}
          <Form.Select aria-label="Filter by source" value={filters.sourceId} onChange={select('sourceId')}>
            <option value="">All sources</option>
            {sources.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Form.Select>
          {narrowed || filters.period !== 'month' ? (
            <Button variant="link" onClick={onReset}>
              Reset filters
            </Button>
          ) : null}
        </div>
      </div>
    </Card>
  );
}
