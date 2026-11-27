import Card from 'react-bootstrap/Card';
import Placeholder from 'react-bootstrap/Placeholder';
import { ArrowDown, ArrowUp, Dash } from 'react-bootstrap-icons';
import './StatCard.css';

const DELTA = {
  up: { icon: <ArrowUp />, word: 'Up' },
  down: { icon: <ArrowDown />, word: 'Down' },
  flat: { icon: <Dash />, word: 'No change' },
};

/**
 * One headline number with an optional comparison.
 *
 * `delta` is `{ value: '12%', direction: 'up'|'down'|'flat', label?: 'vs last week', goodWhen?: 'up'|'down' }`.
 * `goodWhen: 'down'` colours a rise red, for metrics such as overdue follow-ups.
 * Pass `onClick` to make the whole card a button (drill through to a list). `live` adds the entrance and hover motion;
 * `order` staggers the entrance.
 *
 * Every card has the same minimum height and always renders its bottom line (even when empty), so a row of
 * cards stays even whether or not each one has a hint.
 */
export function StatCard({
  label,
  value,
  icon,
  tone = 'accent',
  delta,
  hint,
  loading = false,
  active = false,
  onClick,
  className = '',
  live = false,
  order = 0,
}) {
  const good = delta && delta.direction !== 'flat' ? delta.direction === (delta.goodWhen ?? 'up') : null;
  const deltaClass = good === null ? 'flat' : good ? 'good' : 'bad';
  const interactive = Boolean(onClick) && !loading;

  return (
    <Card
      as={interactive ? 'button' : 'div'}
      type={interactive ? 'button' : undefined}
      onClick={interactive ? onClick : undefined}
      aria-busy={loading || undefined}
      aria-pressed={interactive ? active : undefined}
      data-tone={tone}
      style={live ? { '--card-order': order } : undefined}
      className={`crm-stat-card ${interactive ? 'crm-stat-card--interactive' : ''} ${active ? 'is-active' : ''} ${live ? 'crm-stat-card--live' : ''} ${className}`}
    >
      {loading ? (
        <Placeholder as="div" animation="glow" className="crm-stat-card__skeleton" aria-hidden="true">
          <Placeholder xs={6} />
          <Placeholder xs={4} size="lg" />
          <Placeholder xs={8} />
        </Placeholder>
      ) : (
        <>
          <div className="crm-stat-card__head">
            <span className="crm-stat-card__label">{label}</span>
            {icon ? (
              <span className="crm-stat-card__icon" aria-hidden="true">
                {icon}
              </span>
            ) : null}
          </div>
          <div className="crm-stat-card__value crm-mono">{value}</div>
          <div className="crm-stat-card__meta">
            {delta ? (
              <span className={`crm-stat-card__delta crm-stat-card__delta--${deltaClass}`}>
                <span aria-hidden="true">{DELTA[delta.direction].icon}</span>
                <span className="visually-hidden">{DELTA[delta.direction].word}</span>
                <span>{delta.value}</span>
              </span>
            ) : null}
            <span>{delta ? delta.label : hint}</span>
          </div>
        </>
      )}
    </Card>
  );
}
