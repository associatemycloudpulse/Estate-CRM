import './ByLine.css';

/** Who did something, the same everywhere: the caption at the left edge, the person at the right edge. */
export function ByLine({ name, label = 'By', className = '' }) {
  return (
    <div className={`crm-by ${className}`.trim()}>
      <span className="crm-by__label">{label}</span>
      <span className="crm-by__name">{name}</span>
    </div>
  );
}
