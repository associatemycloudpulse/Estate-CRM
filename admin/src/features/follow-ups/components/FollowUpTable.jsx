import Dropdown from 'react-bootstrap/Dropdown';
import Table from 'react-bootstrap/Table';
import { ThreeDots } from 'react-bootstrap-icons';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui';
import { followUpDetailPath, followUpEditPath, leadDetailPath } from '@/constants/routePaths';
import { FollowUpStatusBadge, PriorityBadge } from '@/features/follow-ups/components/FollowUpBadges';
import { outcomeLabel, typeLabel } from '@/features/follow-ups/followUpFormat';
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
  const time = valid ? d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '';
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

/**
 * Follow-up rows. `canManage` shows Complete / Reschedule and a "more" menu for pending tasks; `showLead` is false on a
 * lead's own page, where the "Linked to" column would only repeat the lead. `onAction(kind, followUp)` is from
 * useFollowUpDialogs.
 */
export function FollowUpTable({ items, canManage, showLead = true, onAction }) {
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
                <Link to={followUpDetailPath(f.id)} className="crm-strong crm-link">
                  {f.title}
                </Link>
                <div className="crm-small crm-muted">
                  {typeLabel(f.type)}
                  {f.outcomeCode ? ` · ${outcomeLabel(f.outcomeCode)}` : f.outcome ? ` · ${f.outcome}` : ''}
                </div>
                <div className="crm-fu-status">
                  <PriorityBadge priority={f.priority} />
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
