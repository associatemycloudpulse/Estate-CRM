import { useState } from 'react';
import Form from 'react-bootstrap/Form';
import ListGroup from 'react-bootstrap/ListGroup';
import { Button, FormField, Modal, SearchBar } from '@/components/ui';
import { LeadPicker } from '@/components/forms/LeadPicker';
import { useAvailableProperties } from '@/features/properties/hooks/useProperties';
import { fieldErrorsFromApi } from '@/lib/api/query';
import { formatMoney, fromMinor, isPositiveAmount, toMinor } from '@/lib/utils/money';

function PropertyPicker({ value, onChange, currency }) {
  const [search, setSearch] = useState('');
  const results = useAvailableProperties({ search }, { enabled: search.length >= 2 });

  if (value) {
    return (
      <div className="crm-cluster crm-cluster--between crm-item">
        <span>
          <strong>{value.title}</strong> <span className="crm-muted">{formatMoney(value.priceMinor, currency)}</span>
        </span>
        <Button size="sm" onClick={() => onChange(null)}>
          Change
        </Button>
      </div>
    );
  }
  return (
    <div className="crm-stack crm-stack--sm">
      <SearchBar ariaLabel="Search available units" placeholder="Search an available unit by title or number" onSearch={setSearch} minLength={2} />
      {search.length >= 2 ? (
        results.isLoading ? (
          <p className="crm-muted crm-flush">Searching…</p>
        ) : results.data?.data.length ? (
          <ListGroup>
            {results.data.data.map((p) => (
              <ListGroup.Item key={p.id} action onClick={() => onChange(p)}>
                {p.title} <span className="crm-muted">· {p.projectName ?? 'Standalone'} · {formatMoney(p.priceMinor, currency)}</span>
              </ListGroup.Item>
            ))}
          </ListGroup>
        ) : (
          <p className="crm-muted crm-flush">No available units found.</p>
        )
      ) : null}
    </div>
  );
}

/** Reserve a unit for a lead. Pass `lead` and/or `property` to pre-select (and lock) either side. */
export function BookingFormModal({ lead, property, currency = 'INR', onClose, onSubmit }) {
  const [pickedLead, setPickedLead] = useState(lead ?? null);
  const [pickedProperty, setPickedProperty] = useState(property ?? null);
  const [values, setValues] = useState({ agreed: '', bookingAmount: '', hours: '', discountReason: '', notes: '' });
  const [errors, setErrors] = useState({});
  const set = (key) => (e) => setValues((v) => ({ ...v, [key]: e.target.value }));

  const list = pickedProperty?.priceMinor ?? null;
  const agreedMinor = values.agreed === '' ? list : toMinor(values.agreed);
  const discount = list != null && agreedMinor != null && agreedMinor < list ? list - agreedMinor : 0;

  async function handleSubmit() {
    const found = {};
    if (!pickedLead) found.leadId = 'Choose a lead';
    if (!pickedProperty) found.propertyId = 'Choose a unit';
    if (values.agreed !== '' && !isPositiveAmount(values.agreed)) found.agreedPriceMinor = 'Enter an amount greater than zero';
    if (values.bookingAmount !== '' && toMinor(values.bookingAmount) == null) found.bookingAmountMinor = 'Enter a number';
    if (agreedMinor != null && values.bookingAmount !== '' && toMinor(values.bookingAmount) > agreedMinor) found.bookingAmountMinor = 'The booking amount cannot exceed the agreed price';
    if (values.hours !== '' && !(Number.isInteger(Number(values.hours)) && Number(values.hours) >= 1 && Number(values.hours) <= 720)) found.reservationHours = 'Between 1 and 720 hours';
    setErrors(found);
    if (Object.keys(found).length) return;

    const body = {
      leadId: pickedLead.id,
      propertyId: pickedProperty.id,
      bookingAmountMinor: toMinor(values.bookingAmount) ?? 0,
    };
    if (values.agreed !== '') body.agreedPriceMinor = toMinor(values.agreed);
    if (values.hours !== '') body.reservationHours = Number(values.hours);
    if (values.discountReason.trim()) body.discountReason = values.discountReason.trim();
    if (values.notes.trim()) body.notes = values.notes.trim();
    try {
      await onSubmit(body);
    } catch (error) {
      setErrors(fieldErrorsFromApi(error));
    }
  }

  return (
    <Modal open title="Reserve a unit" description="The unit is held for the buyer until the reservation is confirmed or expires." onClose={onClose} onSubmit={handleSubmit} submitText="Reserve unit">
      {errors._form ? (
        <div className="alert alert-danger" role="alert">
          {errors._form}
        </div>
      ) : null}
      <FormField label="Lead" required group error={!pickedLead ? errors.leadId : undefined}>
        {() => (lead ? <div className="crm-item"><strong>{lead.name}</strong> <span className="crm-muted">{lead.leadCode}</span></div> : <LeadPicker value={pickedLead} onChange={setPickedLead} />)}
      </FormField>
      <FormField label="Unit" required group error={!pickedProperty ? errors.propertyId : undefined}>
        {() => (property ? <div className="crm-item"><strong>{property.title}</strong> <span className="crm-muted">{formatMoney(property.priceMinor, currency)}</span></div> : <PropertyPicker value={pickedProperty} onChange={setPickedProperty} currency={currency} />)}
      </FormField>
      <div className="crm-grid">
        <div className="crm-col-sm-6">
          <FormField label={`Agreed price (${currency})`} optional help={list != null ? `List price ${formatMoney(list, currency)}` : undefined} error={errors.agreedPriceMinor} className="crm-form-field--flush">
            <Form.Control value={values.agreed} onChange={set('agreed')} inputMode="decimal" placeholder={list != null ? fromMinor(list) : ''} />
          </FormField>
        </div>
        <div className="crm-col-sm-6">
          <FormField label={`Booking amount (${currency})`} optional error={errors.bookingAmountMinor} className="crm-form-field--flush">
            <Form.Control value={values.bookingAmount} onChange={set('bookingAmount')} inputMode="decimal" />
          </FormField>
        </div>
      </div>
      {discount > 0 ? (
        <div className="crm-mt-3">
          <div className="alert alert-warning crm-alert-tight" role="status">
            Discount of {formatMoney(discount, currency)}. Large discounts must be approved by someone else before the booking can be confirmed.
          </div>
          <FormField label="Discount reason" error={errors.discountReason} className="crm-form-field--flush">
            <Form.Control value={values.discountReason} onChange={set('discountReason')} maxLength={300} />
          </FormField>
        </div>
      ) : null}
      <div className="crm-mt-3">
        <FormField label="Hold for (hours)" optional help="Defaults to the company setting." error={errors.reservationHours} className="crm-form-field--flush">
          <Form.Control value={values.hours} onChange={set('hours')} inputMode="numeric" />
        </FormField>
      </div>
      <div className="crm-mt-3">
        <FormField label="Notes" optional className="crm-form-field--flush">
          <Form.Control as="textarea" rows={2} value={values.notes} onChange={set('notes')} maxLength={1000} />
        </FormField>
      </div>
    </Modal>
  );
}
