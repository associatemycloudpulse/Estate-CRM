import Form from 'react-bootstrap/Form';
import { Link } from 'react-router-dom';
import { StatusBadge } from '@/components/ui';
import { UserAvatar } from '@/features/auth/components/UserAvatar';
import { compactMoney, sourceText, stageShortName } from '@/features/leads/leadFormat';
import { leadValueMinor } from '@/features/leads/pipelineBoard';
import { leadDetailPath } from '@/constants/routePaths';
import { formatDate } from '@/lib/utils/format';

const day = (value) => (value ? formatDate(value).split(',')[0] : '');

/**
 * One lead as a board card. `fields` says which details the person chose to see. It can be dragged when `movable`; the
 * "Move to…" menu is the keyboard and touch way to do the same thing.
 */
export function PipelineCard({ lead, stages, fields, currency, movable, targets, onDragStart, onDragEnd, onMove }) {
  const show = (key) => fields.includes(key);
  const value = leadValueMinor(lead);
  const rows = [
    ['code', 'Code', lead.leadCode],
    ['phone', 'Phone', lead.phone],
    ['email', 'Email', lead.email],
    ['budget', 'Budget', value ? compactMoney(value, currency) : ''],
    ['source', 'Source', sourceText(lead)],
    ['location', 'Location', [lead.location?.locality, lead.location?.city].filter(Boolean).join(', ')],
    ['followUp', 'Follow-up', day(lead.nextFollowUpAt)],
    ['stageSince', 'In stage since', day(lead.stageEnteredAt)],
    ['tags', 'Tags', (lead.tags ?? []).join(', ')],
  ].filter(([key]) => show(key));
  const owner = lead.ownerName ?? 'Unassigned';

  return (
    <li
      className={`crm-board-card${movable ? ' is-movable' : ''}`}
      draggable={movable}
      onDragStart={movable ? () => onDragStart(lead) : undefined}
      onDragEnd={onDragEnd}
    >
      <div className="crm-board-card__top">
        <Link to={leadDetailPath(lead.id)} className="crm-board-card__name">
          {lead.name}
        </Link>
        {show('temperature') && lead.priority && lead.priority !== 'not_assessed' ? <StatusBadge domain="leadPriority" value={lead.priority} size="sm" dot={false} /> : null}
      </div>
      {lead.stalled ? (
        <span>
          <StatusBadge tone="warning" size="sm" dot={false}>
            Stalled · {lead.daysInStage}d
          </StatusBadge>
        </span>
      ) : null}
      {rows.length ? (
        <dl className="crm-board-card__facts">
          {rows.map(([key, label, text]) => (
            <div key={key}>
              <dt>{label}</dt>
              <dd>{text || '—'}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {show('owner') || movable ? (
        <div className="crm-board-card__foot">
          {show('owner') ? (
            <span className="crm-board-card__owner">
              <span aria-hidden="true">
                <UserAvatar user={{ name: owner }} size="1.5rem" />
              </span>
              <span>{owner}</span>
            </span>
          ) : null}
          {movable ? (
            <Form.Select size="sm" className="crm-board-card__move" aria-label={`Move ${lead.name} to stage`} value="" onChange={(e) => e.target.value && onMove(lead, e.target.value)}>
              <option value="">Move to…</option>
              {targets.map((s) => (
                <option key={s.key} value={s.key}>
                  {stageShortName(stages, s.key)}
                </option>
              ))}
            </Form.Select>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}
