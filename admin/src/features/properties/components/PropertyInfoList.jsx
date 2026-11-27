import { typeLabel } from '@/features/properties/components/PropertyFormModal';
import { compactMoney } from '@/lib/utils/money';
import './PropertyInfoList.css';

const has = (v) => v !== null && v !== undefined && String(v).trim() !== '';
const sqft = (n) => `${Number(n).toLocaleString('en-IN')} sq. ft.`;
const words = (v) =>
  String(v)
    .split('_')
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join('-');

/** A plot in a residential or plotted project is a "Residential Plot", in a commercial project a "Commercial Plot"; otherwise just "Plot". */
const plotLabel = (projectType) =>
  projectType === 'residential' || projectType === 'plotted' ? 'Residential Plot' : projectType === 'commercial' ? 'Commercial Plot' : typeLabel('plot');

/**
 * The label and value rows for one property, chosen by its type. Empty values give no row at all, so there are never
 * blank labels or placeholders. Works on the full record and on the slim one the unit picker returns (missing fields are
 * simply left out).
 *
 * - `summary` (a chosen unit): Project, Unit Number, then Configuration and the largest area for apartments and villas,
 *   Property Type and Plot Area for plots, Property Type, Floor and area for commercial and other types, then Price.
 * - `full` (the property's own page): every recorded attribute. The page header already carries the name, project and
 *   unit, so those are not repeated.
 */
export function propertyInfoRows(p, { currency = 'INR', variant = 'summary' } = {}) {
  const rows = [];
  const add = (label, value, tone) => {
    if (has(value)) rows.push({ label, value: String(value), tone });
  };
  const a = p.area ?? {};
  const floor = has(p.floor) ? `${p.floor}${has(p.totalFloors) ? ` of ${p.totalFloors}` : ''}` : null;
  const bigArea = has(a.superBuiltUpSqFt)
    ? ['Super Area', a.superBuiltUpSqFt]
    : has(a.builtUpSqFt)
      ? ['Built-up Area', a.builtUpSqFt]
      : has(a.carpetSqFt)
        ? ['Carpet Area', a.carpetSqFt]
        : null;

  if (variant === 'full') {
    add('Type', has(p.type) ? typeLabel(p.type, p.typeOther) : null);
    add('For', p.listingPurpose === 'rent' ? 'Rent' : p.listingPurpose === 'sale' ? 'Sale' : null);
    add('Configuration', p.configuration);
    add('Bedrooms / bathrooms', has(p.bedrooms) || has(p.bathrooms) ? `${p.bedrooms ?? '—'} / ${p.bathrooms ?? '—'}` : null);
    add('Floor', floor);
    add('Super Area', has(a.superBuiltUpSqFt) ? sqft(a.superBuiltUpSqFt) : null);
    add('Built-up Area', has(a.builtUpSqFt) ? sqft(a.builtUpSqFt) : null);
    add('Carpet Area', has(a.carpetSqFt) ? sqft(a.carpetSqFt) : null);
    add('Plot Area', has(a.plotSqFt) ? sqft(a.plotSqFt) : null);
    add('Facing', has(p.facing) ? words(p.facing) : null);
    add('City', p.address?.city);
    add('Price', has(p.priceMinor) ? compactMoney(p.priceMinor, currency) : null, 'price');
    add('Amenities', p.amenities?.length ? p.amenities.join(', ') : null);
    return rows;
  }

  const titleHasProject = has(p.projectName) && String(p.title ?? '').toLowerCase().includes(String(p.projectName).toLowerCase());
  if (!titleHasProject) add('Project', p.projectName);
  add('Unit Number', p.unitNumber);
  if (p.type === 'apartment' || p.type === 'villa') {
    add('Configuration', p.configuration);
    if (bigArea) add(bigArea[0], sqft(bigArea[1]));
  } else if (p.type === 'plot') {
    add('Property Type', plotLabel(p.projectType));
    add('Plot Area', has(a.plotSqFt) ? sqft(a.plotSqFt) : null);
  } else if (has(p.type)) {
    add('Property Type', typeLabel(p.type, p.typeOther));
    add('Floor', floor);
    const area = has(a.builtUpSqFt) ? ['Built-up Area', a.builtUpSqFt] : has(a.carpetSqFt) ? ['Carpet Area', a.carpetSqFt] : null;
    if (area) add(area[0], sqft(area[1]));
  }
  add('Price', has(p.priceMinor) ? compactMoney(p.priceMinor, currency) : null, 'price');
  return rows;
}

/** Property information as a heading and a clean label (left) / value (right) list. */
export function PropertyInfoList({ property, currency = 'INR', variant = 'summary', showTitle = true }) {
  const rows = propertyInfoRows(property, { currency, variant });
  const heading = has(property.title) ? property.title : property.projectName;
  return (
    <div className={`crm-propinfo crm-propinfo--${variant}`}>
      {showTitle && has(heading) ? <div className="crm-propinfo__title">{heading}</div> : null}
      {rows.length ? (
        <dl className="crm-propinfo__rows">
          {rows.map((r) => (
            <div key={r.label} className={`crm-propinfo__row${r.tone ? ` crm-propinfo__row--${r.tone}` : ''}`}>
              <dt>{r.label}</dt>
              <dd>{r.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </div>
  );
}
