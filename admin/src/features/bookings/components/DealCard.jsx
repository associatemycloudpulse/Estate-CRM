import Card from 'react-bootstrap/Card';
import { Building, CalendarCheck, CalendarEvent, FileEarmarkCheck, Flag, Person, PersonBadge, PersonLinesFill } from 'react-bootstrap-icons';
import { Link } from 'react-router-dom';
import { StackedWhen, StatusBadge } from '@/components/ui';
import { leadDetailPath, propertyDetailPath } from '@/constants/routePaths';
import { VERIFICATION_STATUSES } from '@/features/bookings/bookingFormat';
import { exactMoney, formatMoney } from '@/lib/utils/money';
import './BookingPanels.css';

/** One headline figure: short form large, the exact amount under it. */
function Price({ label, minor, currency, main = false }) {
  return (
    <div className={`crm-deal__price${main ? ' crm-deal__price--main' : ''}`}>
      <dt>{label}</dt>
      <dd title={minor == null ? undefined : exactMoney(minor, currency)}>{formatMoney(minor, currency)}</dd>
    </div>
  );
}

function Fact({ icon: Icon, label, children }) {
  return (
    <div className="crm-deal__fact">
      <span className="crm-deal__icon">
        <Icon aria-hidden />
      </span>
      <div className="crm-deal__text">
        <dt>{label}</dt>
        <dd>{children || '—'}</dd>
      </div>
    </div>
  );
}

/** The deal at a glance: the prices, who and what it is about, and its key dates. */
export function DealCard({ booking: b, currency, canViewProperty }) {
  const agreement = VERIFICATION_STATUSES.find(([k]) => k === b.verification.agreementStatus)?.[1] ?? b.verification.agreementStatus;
  return (
    <Card body className="crm-stack crm-deal">
      <h2 className="crm-card-title">Deal</h2>
      <dl className="crm-deal__prices">
        <Price label="Agreed price" minor={b.agreedPriceMinor} currency={currency} main />
        <Price label="List price" minor={b.property.listPriceMinor} currency={currency} />
        <Price label="Booking amount" minor={b.bookingAmountMinor} currency={currency} />
      </dl>
      <dl className="crm-deal__facts">
        <Fact icon={Person} label="Buyer">
          {b.customer?.name}
          {b.customer?.phone ? <span className="crm-deal__sub">{b.customer.phone}</span> : null}
        </Fact>
        <Fact icon={PersonLinesFill} label="Lead">
          <Link to={leadDetailPath(b.leadId)}>
            {b.leadName} ({b.leadCode})
          </Link>
        </Fact>
        <Fact icon={PersonBadge} label="Agent">
          {b.agentName}
        </Fact>
        <Fact icon={Building} label="Unit">
          {canViewProperty ? <Link to={propertyDetailPath(b.propertyId)}>{b.property.title}</Link> : b.property.title}
        </Fact>
      </dl>
      <dl className="crm-deal__facts crm-deal__facts--dates">
        <Fact icon={CalendarEvent} label="Booked on">
          <StackedWhen value={b.bookingDate} />
        </Fact>
        <Fact icon={CalendarCheck} label="Confirmed on">
          {b.confirmedAt ? <StackedWhen value={b.confirmedAt} /> : null}
        </Fact>
        <Fact icon={FileEarmarkCheck} label="Agreement">
          {agreement}
        </Fact>
        <Fact icon={Flag} label="Closure date">
          {b.dealClosedAt ? <StackedWhen value={b.dealClosedAt} /> : null}
        </Fact>
      </dl>
      {b.discount ? (
        <div className="crm-deal__note">
          <strong>Discount</strong>
          <span>
            {formatMoney(b.discount.amountMinor, currency)} ({b.discount.percent}%){b.discount.reason ? ` — ${b.discount.reason}` : ''}
          </span>
          {b.discount.requiresApproval ? (
            <StatusBadge tone={b.discount.approved ? 'success' : 'warning'} size="sm" dot={false}>
              {b.discount.approved ? 'Approved' : 'Needs approval'}
            </StatusBadge>
          ) : null}
        </div>
      ) : null}
      {b.notes ? (
        <div className="crm-deal__note">
          <strong>Notes</strong>
          <span>{b.notes}</span>
        </div>
      ) : null}
    </Card>
  );
}
