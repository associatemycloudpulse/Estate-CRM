import Card from 'react-bootstrap/Card';
import { BoxArrowUpRight, CheckLg } from 'react-bootstrap-icons';
import { Button, StatusBadge } from '@/components/ui';
import { projectTypeLabel } from '@/features/projects/components/ProjectFormModal';
import { formatDate } from '@/lib/utils/format';
import './ProjectOverview.css';

function Field({ label, children }) {
  return (
    <div className="crm-field-row crm-col-12">
      <dt className="crm-small crm-muted crm-normal">{label}</dt>
      <dd className="crm-flush">{children || '—'}</dd>
    </div>
  );
}

/** A project's facts: Details and About side by side (stacked on a narrow screen), then its location. */
export function ProjectOverview({ project: p }) {
  const address = [p.address.line1, p.address.locality, p.address.city, p.address.state, p.address.pincode].filter(Boolean).join(', ');
  return (
    <div className="crm-project-overview">
      <Card body>
        <h2 className="crm-card-title crm-card-title--spaced">Details</h2>
        <dl className="crm-fields crm-flush">
          <Field label="Project type">{projectTypeLabel(p.projectType)}</Field>
          <Field label="Project manager">{p.managerName}</Field>
          <Field label="RERA number">{p.rera.number}</Field>
          <Field label="Expected completion">{p.expectedCompletionDate ? formatDate(p.expectedCompletionDate).split(',')[0] : null}</Field>
          <Field label="Website">
            <StatusBadge tone={p.isPublished ? 'success' : 'neutral'} size="sm">
              {p.isPublished ? 'Published' : 'Not published'}
            </StatusBadge>
          </Field>
        </dl>
      </Card>

      <Card body>
        <h2 className="crm-card-title crm-card-title--spaced">About</h2>
        <p className="crm-prewrap">{p.description || <span className="crm-muted">No description yet.</span>}</p>
        <h3 className="crm-project-overview__subtitle">Amenities</h3>
        {p.amenities.length ? (
          <ul className="crm-project-overview__amenities" aria-label="Amenities">
            {p.amenities.map((name) => (
              <li key={name}>
                <CheckLg aria-hidden="true" />
                <span>{name}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="crm-flush crm-muted">—</p>
        )}
      </Card>

      <Card body className="crm-project-overview__location">
        <h2 className="crm-card-title crm-card-title--spaced">Location</h2>
        <div className="crm-project-overview__place">
          <p className="crm-flush">{address || '—'}</p>
          {p.coordinates ? (
            <Button
              as="a"
              size="sm"
              icon={<BoxArrowUpRight />}
              href={`https://www.google.com/maps?q=${p.coordinates.lat},${p.coordinates.lng}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              Open map
            </Button>
          ) : null}
        </div>
      </Card>
    </div>
  );
}
