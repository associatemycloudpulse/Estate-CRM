import Dropdown from 'react-bootstrap/Dropdown';
import Table from 'react-bootstrap/Table';
import { Calendar3, ClockFill, Eye, PencilSquare, ThreeDots } from 'react-bootstrap-icons';
import { Link } from 'react-router-dom';
import { Button, TypeTile } from '@/components/ui';
import { followUpDetailPath, followUpEditPath, leadDetailPath } from '@/constants/routePaths';
import { FollowUpStatusBadge, PriorityBadge } from '@/features/follow-ups/components/FollowUpBadges';
import { formatTime, outcomeLabel, titleWithoutType, typeLabel } from '@/features/follow-ups/followUpFormat';
import './FollowUpTable.css';
import './FollowUpTableWide.css';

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

const AVATAR_COLORS = ['#2563eb', '#7c3aed', '#ea580c', '#16a34a', '#db2777', '#0891b2'];

function LeadAvatar({ name = '?' }) {
  const color = AVATAR_COLORS[[...name].reduce((n, ch) => n + ch.charCodeAt(0), 0) % AVATAR_COLORS.length];
  return (
    <span className="crm-fut__avatar" style={{ background: color }} aria-hidden="true">
      {name.trim().charAt(0).toUpperCase()}
    </span>
  );
}

/** The full-width list: icon tiles, avatars, status pills and round icon buttons. */
function WideTable({ items, canManage, onAction }) {
  return (
    <div className="crm-fut">
      <div className="table-responsive">
        <table className="crm-fut__table">
          <thead>
            <tr>
              <th scope="col">Task</th>
              <th scope="col">Due</th>
              <th scope="col">Assigned to</th>
              <th scope="col">Status</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {items.map((f) => {
              const d = f.dueAt ? new Date(f.dueAt) : null;
              const valid = d && !Number.isNaN(d.getTime());
              const date = valid ? d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
              const time = valid ? formatTime(d) : '';
              const pending = f.status === 'pending';
              const sub = f.outcomeCode ? outcomeLabel(f.outcomeCode) : f.outcome;
              return (
                <tr key={f.id}>
                  <td>
                    <div className="crm-fut__task">
                      <TypeTile type={f.type} title={typeLabel(f.type)} />
                      <div className="crm-fut__task-text">
                        <Link to={followUpDetailPath(f.id)} className="crm-fut__title">
                          {titleWithoutType(f.title, f.type)}
                        </Link>
                        {sub ? (
                          <div>
                            <span className="crm-fut__chip">{sub}</span>
                          </div>
                        ) : null}
                      </div>
                    </div>
                  </td>
                  <td className={f.isOverdue ? 'crm-fut__due is-overdue' : 'crm-fut__due'}>
                    <div className="crm-fut__due-line">
                      <Calendar3 aria-hidden="true" /> <strong>{date}</strong>
                    </div>
                    {time ? (
                      <div className="crm-fut__due-line crm-fut__due-line--time">
                        <ClockFill aria-hidden="true" /> {time}
                      </div>
                    ) : null}
                    {f.rescheduleCount ? <div className="crm-fut__moved">Moved {f.rescheduleCount}×</div> : null}
                  </td>
                  <td>
                    {f.ownerName ? (
                      <span className="crm-fut__owner">
                        <LeadAvatar name={f.ownerName} />
                        {f.ownerName}
                      </span>
                    ) : (
                      <span className="crm-muted">—</span>
                    )}
                  </td>
                  <td>
                    <FollowUpStatusBadge followUp={f} />
                  </td>
                  <td>
                    <div className="crm-fut__actions">
                      {canManage && pending ? (
                        <>
                          <button type="button" className="crm-fut__complete" onClick={() => onAction('complete', f)}>
                            Complete
                          </button>
                          <button type="button" className="crm-fut__round" aria-label="Reschedule" title="Reschedule" onClick={() => onAction('reschedule', f)}>
                            <Calendar3 aria-hidden="true" />
                          </button>
                        </>
                      ) : (
                        <>
                          <Link to={followUpDetailPath(f.id)} className="crm-fut__round" aria-label={`Open ${f.title}`} title="Open task">
                            <Eye aria-hidden="true" />
                          </Link>
                          {canManage && f.status !== 'cancelled' ? (
                            <Link to={followUpEditPath(f.id)} className="crm-fut__round" aria-label={`Edit ${f.title}`} title="Edit">
                              <PencilSquare aria-hidden="true" />
                            </Link>
                          ) : null}
                        </>
                      )}
                      <Dropdown align="end">
                        <Dropdown.Toggle variant="light" aria-label={`More actions for ${f.title}`} className="crm-fut__round">
                          <ThreeDots aria-hidden="true" />
                        </Dropdown.Toggle>
                        <Dropdown.Menu>
                          <Dropdown.Item as={Link} to={followUpDetailPath(f.id)}>
                            Open task
                          </Dropdown.Item>
                          {canManage && pending ? (
                            <>
                              {f.inProgress ? null : <Dropdown.Item onClick={() => onAction('start', f)}>Start</Dropdown.Item>}
                              <Dropdown.Item as={Link} to={followUpEditPath(f.id)}>
                                Edit
                              </Dropdown.Item>
                              <Dropdown.Item className="crm-danger" onClick={() => onAction('cancel', f)}>
                                Cancel
                              </Dropdown.Item>
                            </>
                          ) : null}
                        </Dropdown.Menu>
                      </Dropdown>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/**
 * Follow-up rows. `canManage` shows Complete / Reschedule and a "more" menu for pending tasks; `showLead` is false on a
 * lead's own page, where the "Linked to" column would only repeat the lead. `onAction(kind, followUp)` is from
 * useFollowUpDialogs.
 */
export function FollowUpTable({ items, canManage, showLead = true, onAction }) {
  if (showLead) return <WideTable items={items} canManage={canManage} onAction={onAction} />;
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
                  <Dropdown align="end">
                    <Dropdown.Toggle size="sm" variant="light" aria-label={`More actions for ${f.title}`} className="crm-fu-more">
                      <ThreeDots aria-hidden="true" />
                    </Dropdown.Toggle>
                    <Dropdown.Menu>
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
                    </Dropdown.Menu>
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
