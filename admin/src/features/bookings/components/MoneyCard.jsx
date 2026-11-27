import Card from 'react-bootstrap/Card';
import { formatMoney } from '@/lib/utils/money';
import './BookingPanels.css';

/** What is still owed, how far the buyer has paid, and the three figures behind it. */
export function MoneyCard({ booking: b, currency }) {
  const { scheduledMinor, paidMinor, refundedMinor, outstandingMinor } = b.totals;
  const net = Math.max(paidMinor - refundedMinor, 0);
  const percent = b.agreedPriceMinor > 0 ? Math.min(Math.round((net / b.agreedPriceMinor) * 100), 100) : 0;
  return (
    <Card body className="crm-stack crm-money">
      <h2 className="crm-card-title">Money</h2>
      <dl className="crm-money__due">
        <dt>Outstanding</dt>
        <dd>{formatMoney(outstandingMinor, currency)}</dd>
      </dl>
      <div>
        <div className="crm-bar" role="progressbar" aria-label="Share of the agreed price received" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
          <span style={{ width: `${percent}%` }} />
        </div>
        <p className="crm-money__percent">{percent}% of the agreed price received</p>
      </div>
      <dl className="crm-money__parts">
        {[
          ['Planned', scheduledMinor, 'info'],
          ['Received', paidMinor, 'success'],
          ['Refunded', refundedMinor, 'warning'],
        ].map(([label, value, tone]) => (
          <div key={label} data-tone={tone}>
            <dt>{label}</dt>
            <dd>{formatMoney(value, currency)}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}
