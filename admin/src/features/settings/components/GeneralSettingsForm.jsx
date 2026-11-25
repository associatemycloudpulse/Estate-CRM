import { useState } from 'react';
import Card from 'react-bootstrap/Card';
import Form from 'react-bootstrap/Form';
import { Button, FormField } from '@/components/ui';
import { fieldErrorsFromApi } from '@/lib/api/query';
import { DATE_FORMATS } from '@/lib/utils/dateFormat';

const TIMEZONES = ['Asia/Kolkata', 'Asia/Dubai', 'Asia/Singapore', 'Europe/London', 'America/New_York', 'UTC'];

/** Company profile + currency / timezone / language. Remount with a new `key` to reset the draft. */
export function GeneralSettingsForm({ settings, canManage, onSave }) {
  const { company, general } = settings;
  const toValues = () => ({
    name: company.name ?? '',
    legalName: company.legalName ?? '',
    email: company.contact.email ?? '',
    phone: company.contact.phone ?? '',
    website: company.contact.website ?? '',
    currency: general.currency,
    timezone: general.timezone,
    language: general.language,
    dateFormat: general.dateFormat ?? 'DD MMM YYYY',
    line1: company.address?.line1 ?? '',
    line2: company.address?.line2 ?? '',
    city: company.address?.city ?? '',
    state: company.address?.state ?? '',
    pincode: company.address?.pincode ?? '',
    country: company.address?.country ?? '',
  });
  const [values, setValues] = useState(toValues);
  const [errors, setErrors] = useState({});
  const dirty = JSON.stringify(values) !== JSON.stringify(toValues());
  function handleCancel() {
    setValues(toValues());
    setErrors({});
  }
  const [saving, setSaving] = useState(false);
  const set = (key) => (event) => setValues((v) => ({ ...v, [key]: event.target.value }));

  async function handleSubmit(event) {
    event.preventDefault();
    const found = {};
    if (values.name.trim().length < 2) found['company.name'] = 'Enter at least 2 characters';
    if (!/^[A-Za-z]{3}$/.test(values.currency.trim())) found['general.currency'] = 'Use a 3-letter code like INR';
    if (values.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email.trim())) {
      found['company.contact.email'] = 'Enter a valid email address';
    }
    setErrors(found);
    if (Object.keys(found).length) return;

    setSaving(true);
    try {
      await onSave({
        company: {
          name: values.name.trim(),
          legalName: values.legalName.trim() || null,
          address: { line1: values.line1.trim() || null, line2: values.line2.trim() || null, city: values.city.trim() || null, state: values.state.trim() || null, pincode: values.pincode.trim() || null, country: values.country.trim() || null },
          contact: {
            email: values.email.trim() || null,
            phone: values.phone.trim() || null,
            website: values.website.trim() || null,
          },
        },
        general: { currency: values.currency.trim().toUpperCase(), timezone: values.timezone, language: values.language.trim(), dateFormat: values.dateFormat },
      });
    } catch (error) {
      setErrors(fieldErrorsFromApi(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card body>
      <Form onSubmit={handleSubmit} noValidate>
        {errors._form ? (
          <div className="alert alert-danger" role="alert">
            {errors._form}
          </div>
        ) : null}
        <fieldset disabled={!canManage || saving} className="crm-grid">
          <legend className="crm-legend">Company profile</legend>
          <div className="crm-col-md-6">
            <FormField label="Company name" required error={errors['company.name']} className="crm-form-field--flush">
              <Form.Control value={values.name} onChange={set('name')} />
            </FormField>
          </div>
          <div className="crm-col-md-6">
            <FormField label="Legal name" optional className="crm-form-field--flush">
              <Form.Control value={values.legalName} onChange={set('legalName')} />
            </FormField>
          </div>
          <div className="crm-col-md-4">
            <FormField label="Contact email" optional error={errors['company.contact.email']} className="crm-form-field--flush">
              <Form.Control type="email" value={values.email} onChange={set('email')} />
            </FormField>
          </div>
          <div className="crm-col-md-4">
            <FormField label="Contact phone" optional className="crm-form-field--flush">
              <Form.Control value={values.phone} onChange={set('phone')} />
            </FormField>
          </div>
          <div className="crm-col-md-4">
            <FormField label="Website" optional className="crm-form-field--flush">
              <Form.Control value={values.website} onChange={set('website')} />
            </FormField>
          </div>

          <legend className="crm-legend crm-mt-4">Address</legend>
          <div className="crm-col-md-6">
            <FormField label="Address line 1" optional className="crm-form-field--flush">
              <Form.Control value={values.line1} onChange={set('line1')} maxLength={160} />
            </FormField>
          </div>
          <div className="crm-col-md-6">
            <FormField label="Address line 2" optional className="crm-form-field--flush">
              <Form.Control value={values.line2} onChange={set('line2')} maxLength={160} />
            </FormField>
          </div>
          <div className="crm-col-md-3">
            <FormField label="City" optional className="crm-form-field--flush">
              <Form.Control value={values.city} onChange={set('city')} maxLength={80} />
            </FormField>
          </div>
          <div className="crm-col-md-3">
            <FormField label="State" optional className="crm-form-field--flush">
              <Form.Control value={values.state} onChange={set('state')} maxLength={80} />
            </FormField>
          </div>
          <div className="crm-col-md-3">
            <FormField label="Postal code" optional className="crm-form-field--flush">
              <Form.Control value={values.pincode} onChange={set('pincode')} maxLength={12} />
            </FormField>
          </div>
          <div className="crm-col-md-3">
            <FormField label="Country" optional className="crm-form-field--flush">
              <Form.Control value={values.country} onChange={set('country')} maxLength={80} />
            </FormField>
          </div>

          <legend className="crm-legend crm-mt-4">Regional</legend>
          <div className="crm-col-md-4">
            <FormField label="Currency" required error={errors['general.currency']} className="crm-form-field--flush">
              <Form.Control value={values.currency} onChange={set('currency')} maxLength={3} />
            </FormField>
          </div>
          <div className="crm-col-md-4">
            <FormField label="Timezone" required error={errors['general.timezone']} className="crm-form-field--flush">
              <Form.Select value={values.timezone} onChange={set('timezone')}>
                {[...new Set([values.timezone, ...TIMEZONES])].map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </Form.Select>
            </FormField>
          </div>
          <div className="crm-col-md-4">
            <FormField label="Date format" required error={errors['general.dateFormat']} className="crm-form-field--flush">
              <Form.Select value={values.dateFormat} onChange={set('dateFormat')}>
                {DATE_FORMATS.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </Form.Select>
            </FormField>
          </div>
          <div className="crm-col-md-4">
            <FormField label="Language" required error={errors['general.language']} className="crm-form-field--flush">
              <Form.Control value={values.language} onChange={set('language')} maxLength={10} />
            </FormField>
          </div>
        </fieldset>
        {canManage ? (
          <div className="crm-mt-4 crm-form-actions">
            <Button onClick={handleCancel} disabled={saving || !dirty}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={saving}>
              Save changes
            </Button>
          </div>
        ) : null}
      </Form>
    </Card>
  );
}
