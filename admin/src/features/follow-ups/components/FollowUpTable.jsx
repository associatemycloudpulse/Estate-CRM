import Dropdown from 'react-bootstrap/Dropdown';
import Table from 'react-bootstrap/Table';
import { ThreeDots, ThreeDotsVertical } from 'react-bootstrap-icons';
import { Link } from 'react-router-dom';
import { Button, TypeTile, FloatingMenu } from '@/components/ui';
import { followUpDetailPath, followUpEditPath, leadDetailPath } from '@/constants/routePaths';
import { FollowUpStatusBadge, PriorityBadge } from '@/features/follow-ups/components/FollowUpBadges';
import { formatTime, outcomeLabel, titleWithoutType, typeLabel } from '@/features/follow-ups/followUpFormat';
import './FollowUpTable.css';

/** Who or what a task is about: the lead, else the customer, else nothing (a general task). */
function LinkedTo({ f }) {
  if (f.leadId) {
    return (
      <>
        <Link to={leadDetailPath(f.leadId)} className="crm-link">
          {f.leadName}
        </Link>
        <div className="crm-small crm-muted">{f.leadCode}</div>
      </>
    );
  }
  if (f.customerName) return <span>{f.customerName}</span>;
  return <span className="crm-muted">General task</span>;
}

/** Due date stacked as date + time. Overdue is shown once, in the Status column, and the date turns red. */
function DueCell({ f }) {
  const d = f.dueAt ? new Date(f.dueAt) : null;
  const valid = d && !Number.isNaN(d.getTime());
  const date = valid ? d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
  const time = valid ? formatTime(d) : '';
  return (
    <td className={`crm-fu-due ${f.isOverdue ? 'is-overdue' : ''}`} data-label="Due">
      <div className="crm-fu-due__date">{date}</div>
      <div className="crm-fu-due__sub">
        {time ? <div className="crm-fu-due__time">{time}</div> : null}
        {f.rescheduleCount ? <div className="crm-fu-due__meta">Moved {f.rescheduleCount}×</div> : null}
      </div>
    </td>
  );
}

/** What can be done with a task from a list: Complete, and the rest in the "more" menu. */
function RowActions({ f, canManage, onAction }) {
  const pending = f.status === 'pending';
  return (
    <div className="crm-fu-actions">
      {canManage && pending ? (
        <Button size="sm" variant="primary" onClick={() => onAction('complete', f)}>
          Complete
        </Button>
      ) : null}
      <Dropdown align="end" drop="up">
        <Dropdown.Toggle size="sm" variant="link" aria-label={`More actions for ${f.title}`} className="p-1 text-reset crm-fu-more">
          <ThreeDotsVertical aria-hidden="true" />
        </Dropdown.Toggle>
        <FloatingMenu>
          <Dropdown.Item as={Link} to={followUpDetailPath(f.id)}>
            Open task
          </Dropdown.Item>
          {canManage && pending ? (
            <>
              <Dropdown.Item onClick={() => onAction('reschedule', f)}>Reschedule</Dropdown.Item>
              {f.inProgress ? null : <Dropdown.Item onClick={() => onAction('start', f)}>Start</Dropdown.Item>}
            </>
          ) : null}
          {canManage && f.status !== 'cancelled' ? (
            <Dropdown.Item as={Link} to={followUpEditPath(f.id)}>
              Edit
            </Dropdown.Item>
          ) : null}
          {canManage && pending ? (
            <Dropdown.Item className="crm-danger" onClick={() => onAction('cancel', f)}>
              Cancel
            </Dropdown.Item>
          ) : null}
        </FloatingMenu>
      </Dropdown>
    </div>
  );
}

/** One day's tasks in a narrow column (beside the calendar): the same words and actions, one task under another. */
export function FollowUpDayList({ items, canManage, onAction }) {
  return (
    <ul className="crm-fu-day">
      {items.map((f) => (
        <li key={f.id} className="crm-fu-day__item">
          <div className="crm-fu-day__top">
            <Link to={followUpDetailPath(f.id)} className="crm-strong crm-link">
              {titleWithoutType(f.title, f.type)}
            </Link>
            <FollowUpStatusBadge followUp={f} />
          </div>
          <div className={`crm-small ${f.isOverdue ? 'crm-danger' : 'crm-muted'}`}>
            {[typeLabel(f.type), f.dueAt ? formatTime(f.dueAt) : null, f.ownerName].filter(Boolean).join(' · ')}
          </div>
          <RowActions f={f} canManage={canManage} onAction={onAction} />
        </li>
      ))}
    </ul>
  );
}

/** The full list, drawn like every other list in the app: plain table, text values and a "more" menu. */
function ListTable({ items, canManage, onAction }) {
  return (
    <div className="table-responsive">
      <Table hover className="crm-table">
        <thead>
          <tr>
            <th scope="col">Task</th>
            <th scope="col">Type</th>
            <th scope="col">Due</th>
            <th scope="col">Assigned to</th>
            <th scope="col">Status</th>
            <th scope="col" className="crm-end">
              Actions
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((f) => {
            const d = f.dueAt ? new Date(f.dueAt) : null;
            const valid = d && !Number.isNaN(d.getTime());
            const date = valid ? d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
            const time = valid ? formatTime(d) : '';
            const sub = f.outcomeCode ? outcomeLabel(f.outcomeCode) : f.outcome;
            return (
              <tr key={f.id}>
                <td>
                  <Link to={followUpDetailPath(f.id)} className="crm-strong crm-link">
                    {titleWithoutType(f.title, f.type)}
                  </Link>
                  {sub ? <div className="crm-small crm-muted">{sub}</div> : null}
                </td>
                <td>{typeLabel(f.type)}</td>
                <td className={`text-nowrap${f.isOverdue ? ' crm-danger' : ''}`}>
                  <div>
                    {date}
                    {time ? <div className={`crm-small${f.isOverdue ? '' : ' crm-muted'}`}>{time}</div> : null}
                    {f.rescheduleCount ? <div className="crm-small crm-muted">Moved {f.rescheduleCount}×</div> : null}
                  </div>
                </td>
                <td>{f.ownerName ?? <span className="crm-muted">—</span>}</td>
                <td>
                  <FollowUpStatusBadge followUp={f} />
                </td>
                <td className="crm-end">
                  <RowActions f={f} canManage={canManage} onAction={onAction} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </Table>
    </div>
  );
}

/**
 * Follow-up rows. `canManage` shows Complete / Reschedule and a "more" menu for pending tasks; `showLead` is false on a
 * lead's own page, where the "Linked to" column would only repeat the lead. `onAction(kind, followUp)` is from
 * useFollowUpDialogs.
 */
export function FollowUpTable({ items, canManage, showLead = true, onAction }) {
  if (showLead) return <ListTable items={items} canManage={canManage} onAction={onAction} />;
  return (
    <div className="table-responsive crm-fu-wrap">
      <Table hover className={`crm-table crm-table--scroll crm-fu-table${showLead ? "" : " crm-fu-table--stacked"}`}>
        <thead>
          <tr>
            <th scope="col">Task</th>
            {showLead ? <th scope="col">Linked to</th> : null}
            <th scope="col">Due</th>
            <th scope="col">Assigned to</th>
            <th scope="col">Status</th>
            <th scope="col" className="crm-end">
              Actions
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((f) => (
            <tr key={f.id}>
              <td data-label="Task">
                <div className="crm-fu-head">
                  <TypeTile type={f.type} size="sm" title={typeLabel(f.type)} />
                  <div className="crm-fu-head__main">
                    {f.outcomeCode || f.outcome ? (
                      <div className="crm-small crm-muted crm-fu-head__type">{f.outcomeCode ? outcomeLabel(f.outcomeCode) : f.outcome}</div>
                    ) : null}
                    <Link to={followUpDetailPath(f.id)} className="crm-strong crm-link">
                      {titleWithoutType(f.title, f.type)}
                    </Link>
                    <div className="crm-fu-status">
                      <PriorityBadge priority={f.priority} />
                    </div>
                  </div>
                </div>
              </td>
              {showLead ? (
                <td data-label="Linked to">
                  <LinkedTo f={f} />
                </td>
              ) : null}
              <DueCell f={f} />
              <td data-label="Assigned to">{f.ownerName ?? '—'}</td>
              <td data-label="Status">
                <FollowUpStatusBadge followUp={f} />
              </td>
              <td className="crm-end" data-label="Actions">
                <div className="crm-fu-actions">
                  {canManage && f.status === 'pending' ? (
                    <>
                      <Button size="sm" variant="primary" onClick={() => onAction('complete', f)}>
                        Complete
                      </Button>
                      {showLead ? (
                        <Button size="sm" onClick={() => onAction('reschedule', f)}>
                          Reschedule
                        </Button>
                      ) : null}
                    </>
                  ) : null}
                  <Dropdown align="end" drop="up">
                    <Dropdown.Toggle size="sm" variant="light" aria-label={`More actions for ${f.title}`} className="crm-fu-more">
                      <ThreeDots aria-hidden="true" />
                    </Dropdown.Toggle>
                    <FloatingMenu>
                      <Dropdown.Item as={Link} to={followUpDetailPath(f.id)}>
                        Open task
                      </Dropdown.Item>
                      {canManage && f.status === 'pending' ? (
                        <>
                          {!showLead ? (
                            <Dropdown.Item onClick={() => onAction('reschedule', f)}>Reschedule</Dropdown.Item>
                          ) : null}
                          {f.inProgress ? null : <Dropdown.Item onClick={() => onAction('start', f)}>Start</Dropdown.Item>}
                          <Dropdown.Item as={Link} to={followUpEditPath(f.id)}>
                            Edit
                          </Dropdown.Item>
                          <Dropdown.Item className="crm-danger" onClick={() => onAction('cancel', f)}>
                            Cancel
                          </Dropdown.Item>
                        </>
                      ) : null}
                    </FloatingMenu>
                  </Dropdown>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </Table>
    </div>
  );
}
