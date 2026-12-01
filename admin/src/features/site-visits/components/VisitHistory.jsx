import { Fragment } from 'react';
import { ErrorState, LoadingSkeleton, StatusBadge } from '@/components/ui';
import { ActivityRow } from '@/components/ui/ActivityRow';
import { useVisitHistory } from '@/features/site-visits/hooks/useSiteVisits';
import { EVENT_LABEL, INTEREST_LABEL } from '@/features/site-visits/visitFormat';
import { formatDate } from '@/lib/utils/format';

const TONE = { scheduled: 'info', confirmed: 'accent', rescheduled: 'warning', completed: 'success', cancelled: 'danger', no_show: 'danger' };

/** The API writes times in UTC as `2026-12-01 12:26`; they are shown in the person's own time, like every other date. */
const STAMP = String.raw`(\d{4}-\d{2}-\d{2} \d{2}:\d{2})`;
const when = (utc) => formatDate(`${utc.replace(' ', 'T')}Z`);
const readable = (text) => text.replace(new RegExp(STAMP, 'g'), (utc) => when(utc));

const COMPLETED = new RegExp(`^(?:Visited ${STAMP} \\(scheduled ${STAMP}\\)\\. )?Interest: (\\w+)\\. Next: ([\\s\\S]*)$`);
const MOVED = new RegExp(`^${STAMP} → ${STAMP}(?:: ([\\s\\S]*))?$`);
const SCHEDULED = new RegExp(`^Scheduled for ${STAMP}$`);

/** An event's sentence split into `{ rows: [[name, value]], next }`; anything unrecognised is shown as written. */
export function historyFacts({ kind, detail }) {
  if (!detail) return { rows: [] };
  let m;
  if (kind === 'completed' && (m = COMPLETED.exec(detail))) {
    const [, visited, booked, interest, next] = m;
    const rows = visited ? [['Visited at', when(visited)], ['Scheduled at', when(booked)]] : [];
    rows.push(['Interest', INTEREST_LABEL[interest] ?? interest]);
    return { rows, next };
  }
  if (kind === 'rescheduled' && (m = MOVED.exec(detail))) {
    const rows = [['Previous schedule', when(m[1])], ['New schedule', when(m[2])]];
    if (m[3]) rows.push(['Reason', m[3]]);
    return { rows };
  }
  if (kind === 'scheduled' && (m = SCHEDULED.exec(detail))) return { rows: [['Scheduled for', when(m[1])]] };
  return { rows: [[kind === 'cancelled' ? 'Reason' : 'Details', readable(detail)]] };
}

/** Everything that happened to a visit: grouped by day, one card per event, facts as "name left, value right". */
export function VisitHistory({ id }) {
  const history = useVisitHistory(id);
  if (history.isLoading) return <LoadingSkeleton count={3} label="Loading history" />;
  if (history.isError) return <ErrorState compact onRetry={() => history.refetch()} />;
  const events = history.data.data;
  return (
    <div className="crm-activity">
      <div className="crm-activity__summary">
        <span>
          {events.length} {events.length === 1 ? 'activity' : 'activities'}
        </span>
        <span>Latest first</span>
      </div>
      <ol className="crm-activity__list" aria-label="Visit history">
        {events.map((e, i) => {
          const { rows, next } = historyFacts(e);
          const tone = TONE[e.kind] ?? 'neutral';
          const [date, time] = formatDate(e.at).split(', ');
          const newDay = i === 0 || formatDate(events[i - 1].at).split(', ')[0] !== date;
          return (
            <Fragment key={`${e.kind}-${e.at}-${i}`}>
              {/* A date heading between the cards; not one of the events. */}
              {newDay ? (
                <li role="presentation" className="crm-activity__day">
                  {date}
                </li>
              ) : null}
              <li className="crm-activity__item">
                <span className="crm-activity__icon" aria-hidden="true">
                  <span className={`crm-activity__dot crm-activity__dot--${tone}`} />
                </span>
                <div className="crm-activity__card">
                  <div className="crm-activity__head">
                    <StatusBadge tone={tone} size="sm" dot={false}>
                      {EVENT_LABEL[e.kind] ?? e.kind}
                    </StatusBadge>
                    {i === 0 ? <span className="crm-activity__tag">Latest activity</span> : null}
                    <span className="crm-activity__time">{time}</span>
                  </div>
                  <dl className="crm-activity__facts">
                    {rows.map(([label, value]) => (
                      <ActivityRow key={label} label={label}>
                        {value}
                      </ActivityRow>
                    ))}
                    {e.byName ? (
                      <ActivityRow label="Performed by" kind="meta">
                        {e.byName}
                      </ActivityRow>
                    ) : null}
                    {next ? (
                      <ActivityRow label="Next step" kind="next">
                        {next}
                      </ActivityRow>
                    ) : null}
                  </dl>
                </div>
              </li>
            </Fragment>
          );
        })}
      </ol>
    </div>
  );
}
