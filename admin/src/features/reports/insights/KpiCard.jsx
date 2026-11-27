import { ArrowDownRight, ArrowUpRight, Dash } from 'react-bootstrap-icons';
import { useCountUp, useGrown } from './insightsHooks';
import './kpi.css';

const DELTA = {
  up: { Icon: ArrowUpRight, word: 'Up' },
  down: { Icon: ArrowDownRight, word: 'Down' },
  flat: { Icon: Dash, word: '' },
};

/** A small trend line of one number per day. Decorative: the same figures are in the daily chart below. */
function Sparkline({ values }) {
  const max = Math.max(1, ...values);
  const step = values.length > 1 ? 100 / (values.length - 1) : 100;
  const points = values.map((v, i) => `${(i * step).toFixed(2)},${(30 - (v / max) * 26).toFixed(2)}`).join(' ');
  return (
    // The key restarts the drawing animation whenever the numbers change.
    <svg key={values.join()} className="kpi__spark" viewBox="0 0 100 32" preserveAspectRatio="none" aria-hidden="true">
      <polygon className="kpi__spark-area" points={`0,32 ${points} 100,32`} />
      <polyline className="kpi__spark-line" points={points} pathLength="1" />
    </svg>
  );
}

/** How much of a whole this figure is, 0 to 100. */
function Meter({ percent }) {
  const grown = useGrown(percent);
  return (
    <div className="kpi__meter" aria-hidden="true">
      <span style={{ width: grown ? `${Math.min(Math.max(percent, 0), 100)}%` : '0%' }} />
    </div>
  );
}

/**
 * One headline number. A numeric `value` counts from what was shown before to the new figure; text is shown as it is.
 * `delta` comes from `kpiDelta`. Give `spark` (one number per day) or `meter` (a percentage) for the strip under the value.
 */
export function KpiCard({ label, value, suffix = '', hint, icon, tone = 'accent', delta, spark, meter, delay = 0 }) {
  const numeric = typeof value === 'number';
  const counted = useCountUp(numeric ? value : NaN, 800, numeric && !Number.isInteger(value) ? 1 : 0);
  const change = delta ? DELTA[delta.direction] : null;
  return (
    <article className={`kpi kpi--${tone}`} style={{ animationDelay: `${delay}s` }} aria-label={label}>
      <div className="kpi__top">
        <span className="kpi__label">{label}</span>
        <span className="kpi__icon" aria-hidden="true">
          {icon}
        </span>
      </div>
      <div className="kpi__row">
        <div className="kpi__value">
          {numeric ? counted : value}
          {suffix}
        </div>
        {change ? (
          <span className={`kpi__delta kpi__delta--${delta.good == null ? 'flat' : delta.good ? 'good' : 'bad'}`} title="Compared with the period before">
            <change.Icon aria-hidden="true" />
            <span className="visually-hidden">{change.word} </span>
            {delta.text}
          </span>
        ) : null}
      </div>
      <div className="kpi__visual">
        {spark?.length ? <Sparkline values={spark} /> : null}
        {meter != null ? <Meter percent={meter} /> : null}
      </div>
      {hint ? <p className="kpi__hint">{hint}</p> : null}
    </article>
  );
}
