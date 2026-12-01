import Dropdown from 'react-bootstrap/Dropdown';
import Table from 'react-bootstrap/Table';
import { ThreeDots } from 'react-bootstrap-icons';
import { Link } from 'react-router-dom';
import { Button, StatusBadge, FloatingMenu } from '@/components/ui';
import { leadDetailPath, siteVisitDetailPath } from '@/constants/routePaths';
import { formatDate, splitDateTime } from '@/lib/utils/format';
import './VisitTable.css';

function WhenCell({ at, visitedAt }) {
  const { date, time } = splitDateTime(at);
  return (
    <td data-label="When" className="crm-visit-when">
      <div className="crm-visit-when__line">
        <strong>{date || '—'}</strong>
      </div>
      {time ? <div className="crm-visit-when__line crm-visit-when__line--time">{time}</div> : null}
      {visitedAt ? <div className="crm-small crm-muted crm-visit-when__actual">Visited early: {formatDate(visitedAt)}</div> : null}
    </td>
  );
}

/**
 * Visit rows with the actions that make sense for each status. Terminal visits (completed, cancelled,
 * no-show) have no actions; "no-show" is only offered once the scheduled time has passed.
 * Primary actions stay visible; secondary ones live in a "more" menu so the column stays compact.
 */
export function VisitTable({ items, canManage, showLead = true, onAction, now = new Date() }) {
  return (
    <div className="table-responsive crm-visit-wrap">
      <Table hover className={`crm-table crm-table--scroll crm-visit-table${showLead ? '' : ' crm-visit-table--stacked'}`}>
        <thead>
          <tr>
            <th scope="col">Visit</th>
            {showLead ? <th scope="col">Lead</th> : null}
            <th scope="col">Where</th>
            <th scope="col">When</th>
            <th scope="col">Agent</th>
            <th scope="col">Status</th>
            {canManage ? (
              <th scope="col" className="crm-end">
                Actions
              </th>
            ) : null}
          </tr>
        </thead>
        <tbody>
          {items.map((v) => {
            const active = v.status === 'scheduled' || v.status === 'confirmed';
            const started = new Date(v.scheduledAt) <= now;
            return (
              <tr key={v.id}>
                <td data-label="Visit">
                  <div className="crm-visit-head__main">
                    <Link to={siteVisitDetailPath(v.id)} className="crm-strong crm-link">
                      {v.visitCode}
                    </Link>
                    {v.rescheduleHistory.length ? <div className="crm-small crm-muted">Rescheduled {v.rescheduleHistory.length}×</div> : null}
                    {v.outcome ? (
                      <div className="crm-small crm-muted crm-visit-interest">
                        <span className="crm-visit-interest__label">
                          Interest<span className="crm-visit-interest__colon">:</span>
                        </span>{' '}
                        <span className="crm-visit-interest__value">{v.outcome.interestLevel}</span>
                      </div>
                    ) : null}
                  </div>
                </td>
                {showLead ? (
                  <td data-label="Lead">
                    <Link to={leadDetailPath(v.leadId)} className="crm-link">
                      {v.leadName}
                    </Link>
                    <div className="crm-small crm-muted">{v.leadCode}</div>
                  </td>
                ) : null}
                <td data-label="Where">
                  {v.projectName ?? '—'}
                  {v.unitNumber ? <div className="crm-small crm-muted">Unit {v.unitNumber}</div> : null}
                </td>
                <WhenCell at={v.scheduledAt} visitedAt={v.visitedAt} />
                <td data-label="Agent">{v.agentName ?? '—'}</td>
                <td data-label="Status">
                  <StatusBadge domain="siteVisit" value={v.status} size="sm" />
                </td>
                {canManage ? (
                  <td className="crm-end" data-label="Actions">
                    {active ? (
                      <div className="crm-visit-actions">
                        {v.status === 'scheduled' ? (
                          <Button size="sm" onClick={() => onAction('confirm', v)}>
                            Confirm
                          </Button>
                        ) : null}
                        <Button size="sm" variant="primary" onClick={() => onAction('complete', v)}>
                          Complete
                        </Button>
                        <Dropdown align="end" drop="up">
                          <Dropdown.Toggle
                            size="sm"
                            variant="light"
                            aria-label={`More actions for ${v.visitCode}`}
                            className="crm-more-toggle"
                          >
                            <ThreeDots aria-hidden="true" />
                          </Dropdown.Toggle>
                          <FloatingMenu>
                            <Dropdown.Item onClick={() => onAction('reschedule', v)}>Reschedule</Dropdown.Item>
                            {started ? <Dropdown.Item onClick={() => onAction('no-show', v)}>No-show</Dropdown.Item> : null}
                            <Dropdown.Item className="crm-danger" onClick={() => onAction('cancel', v)}>
                              Cancel
                            </Dropdown.Item>
                          </FloatingMenu>
                        </Dropdown>
                      </div>
                    ) : null}
                  </td>
                ) : null}
              </tr>
            );
          })}
        </tbody>
      </Table>
    </div>
  );
}
