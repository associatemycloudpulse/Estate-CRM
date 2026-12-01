import Card from 'react-bootstrap/Card';
import { CheckLg } from 'react-bootstrap-icons';
import { DEAL_STAGES } from '@/features/bookings/bookingFormat';
import './DealStage.css';

/** The deal's steps as one line (a column on a narrow screen): done, current and still to come. `children`: the next action. */
export function DealStageCard({ stage, children }) {
  const current = DEAL_STAGES.findIndex(([key]) => key === stage);
  const finished = current === DEAL_STAGES.length - 1;
  return (
    <Card body className="crm-stack crm-stage">
      <div className="crm-stage__head">
        <h2 className="crm-card-title">Deal stage</h2>
        {current >= 0 ? (
          <span className="crm-stage__count">
            Step {current + 1} of {DEAL_STAGES.length}
          </span>
        ) : null}
      </div>
      <ol className="crm-stage__steps" aria-label="Deal stages">
        {DEAL_STAGES.map(([key, label], index) => {
          const state = index < current || (finished && index === current) ? 'done' : index === current ? 'current' : 'todo';
          return (
            <li key={key} className={`crm-stage__step is-${state}`} aria-current={index === current ? 'step' : undefined}>
              <span className="crm-stage__dot" aria-hidden="true">
                {state === 'done' ? <CheckLg /> : index + 1}
              </span>
              <span className="crm-stage__label">
                {label}
                {state === 'done' && index !== current ? <span className="visually-hidden"> (done)</span> : null}
              </span>
            </li>
          );
        })}
      </ol>
      {children}
    </Card>
  );
}
