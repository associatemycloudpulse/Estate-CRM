import Table from 'react-bootstrap/Table';
import { Link } from 'react-router-dom';
import { StatusBadge } from '@/components/ui';
import { propertyDetailPath } from '@/constants/routePaths';
import { typeLabel } from '@/features/properties/components/PropertyFormModal';
import { compactMoney } from '@/lib/utils/money';

/** Inventory rows. `showProject` hides the project column when already inside a project. */
export function PropertyTable({ items, currency = 'INR', showProject = true }) {
  return (
    <div className="table-responsive">
      <Table hover className="crm-table">
        <thead>
          <tr>
            <th scope="col">Property</th>
            {showProject ? <th scope="col" className="crm-center">Project</th> : null}
            <th scope="col" className="crm-center">
              Type
            </th>
            <th scope="col" className="crm-center">
              Price
            </th>
            <th scope="col" className="crm-center">
              Status
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((p) => (
            <tr key={p.id}>
              <td>
                <Link to={propertyDetailPath(p.id)} className="crm-strong crm-link">
                  {p.title}
                </Link>
                <div className="crm-small crm-muted">
                  {[p.unitNumber ? `Unit ${p.unitNumber}` : null, p.configuration, p.area.carpetSqFt ? `${p.area.carpetSqFt} sq ft` : null].filter(Boolean).join(' · ') || '—'}
                </div>
              </td>
              {showProject ? <td className="crm-center">{p.projectName ?? <span className="crm-muted">Standalone</span>}</td> : null}
              <td className="crm-center">{typeLabel(p.type, p.typeOther)}</td>
              <td className="crm-center text-nowrap">{compactMoney(p.priceMinor, currency)}</td>
              <td className="crm-center">
                <span>
                  <StatusBadge domain="property" value={p.status} size="sm" />
                  {p.archivedAt ? <span className="crm-ms-2 crm-small crm-muted">Archived</span> : null}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </Table>
    </div>
  );
}
