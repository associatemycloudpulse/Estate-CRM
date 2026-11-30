import { ArrowCounterclockwise, CashCoin, CheckCircle, ClockHistory, ListCheck, XCircle } from 'react-bootstrap-icons';
import { ByLine, ErrorState, LoadingSkeleton, StackedWhen } from '@/components/ui';
import { useBookingHistory } from '@/features/bookings/hooks/useBookings';
import './BookingPanels.css';

/** The icon and colour of one event, from its action name (for example `payment.refund`). */
function look(action = '') {
  if (/refund|void|reject/.test(action)) return [ArrowCounterclockwise, 'warning'];
  if (/cancel|expire/.test(action)) return [XCircle, 'danger'];
  if (/instalment|waive/.test(action)) return [ListCheck, 'info'];
  if (/payment/.test(action)) return [CashCoin, 'success'];
  if (/confirm|approve|verif/.test(action)) return [CheckCircle, 'success'];
  return [ClockHistory, 'accent'];
}

/** Deal history, newest first: booking events and every payment, refund, void and waiver. Read from the audit trail, so it never loses anything. */
export function DealHistory({ id }) {
  const history = useBookingHistory(id);
  if (history.isLoading) return <LoadingSkeleton count={3} label="Loading history" />;
  if (history.isError) return <ErrorState compact onRetry={() => history.refetch()} />;
  if (!history.data.data.length) return <p className="crm-muted crm-flush">No history yet.</p>;
  return (
    <ol className="crm-timeline" aria-label="Deal history">
      {history.data.data.map((e) => {
        const [Icon, tone] = look(e.action);
        return (
          <li key={e.id} className="crm-timeline__item">
            <span className="crm-timeline__dot" data-tone={tone}>
              <Icon aria-hidden />
            </span>
            <div className="crm-timeline__text">
              <span className="crm-timeline__summary">{e.summary}</span>
            </div>
            <div className="crm-timeline__when">
              <StackedWhen value={e.at} />
            </div>
            <ByLine name={e.actorName ?? '—'} className="crm-timeline__by" />
          </li>
        );
      })}
    </ol>
  );
}
