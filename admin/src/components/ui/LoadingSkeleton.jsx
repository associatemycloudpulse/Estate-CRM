import Card from 'react-bootstrap/Card';
import Placeholder from 'react-bootstrap/Placeholder';
import './LoadingSkeleton.css';

const range = (n) => Array.from({ length: n }, (_, i) => i);

/**
 * Placeholder shown while content loads, announced to screen readers.
 * `variant`: "table" (rows × columns), "cards" (a grid of cards) or
 * "detail" (a block of lines, the default).
 */
export function LoadingSkeleton({ variant = 'detail', count, columns = 4, label = 'Loading', className = '' }) {
  let content;

  if (variant === 'table') {
    content = (
      <Card>
        {range(count ?? 6).map((row) => (
          <Placeholder as="div" animation="glow" className="crm-skeleton__row" style={{ '--crm-skeleton-cols': columns }} key={row}>
            {range(columns).map((col) => (
              <Placeholder key={col} />
            ))}
          </Placeholder>
        ))}
      </Card>
    );
  } else if (variant === 'cards') {
    content = (
      <div className="crm-skeleton__cards">
        {range(count ?? 4).map((card) => (
          <Card body key={card}>
            <Placeholder as="div" animation="glow" className="crm-skeleton__stack">
              <Placeholder xs={6} />
              <Placeholder xs={4} size="lg" />
              <Placeholder xs={8} />
            </Placeholder>
          </Card>
        ))}
      </div>
    );
  } else {
    content = (
      <Card body>
        <Placeholder as="div" animation="glow" className="crm-skeleton__stack">
          <Placeholder xs={5} size="lg" />
          {range(count ?? 4).map((line) => (
            <Placeholder xs={line % 2 ? 9 : 12} key={line} />
          ))}
        </Placeholder>
      </Card>
    );
  }

  return (
    <div className={className} role="status" aria-busy="true" aria-label={label}>
      {content}
    </div>
  );
}
