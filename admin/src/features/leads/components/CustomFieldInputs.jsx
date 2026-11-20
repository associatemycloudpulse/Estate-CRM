import Form from 'react-bootstrap/Form';
import { FormField } from '@/components/ui';

/**
 * The company's custom lead fields as form inputs. The definitions come from the lookups (only active fields), the values
 * live in `values.custom`, keyed by field key. A blank value clears the field when editing.
 */
export function CustomFieldInputs({ fields, values, errors, onChange }) {
  if (!fields?.length) return null;
  const set = (key, value) => onChange({ ...values, [key]: value });

  return (
    <>
      <legend className="crm-legend crm-mt-4">Additional details</legend>
      {fields.map((f) => {
        const error = errors[`customFields.${f.key}`];
        const value = values[f.key];
        let control;
        if (f.type === 'boolean') {
          control = (
            <Form.Select value={value === true ? 'yes' : value === false ? 'no' : ''} onChange={(e) => set(f.key, e.target.value === '' ? '' : e.target.value === 'yes')}>
              <option value="">Not set</option>
              <option value="yes">Yes</option>
              <option value="no">No</option>
            </Form.Select>
          );
        } else if (f.type === 'select') {
          control = (
            <Form.Select value={value ?? ''} onChange={(e) => set(f.key, e.target.value)}>
              <option value="">Not set</option>
              {f.options.map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </Form.Select>
          );
        } else if (f.type === 'multiselect') {
          const chosen = Array.isArray(value) ? value : [];
          control = (
            <div className="crm-stack crm-stack--sm" role="group" aria-label={f.label}>
              {f.options.map((o) => (
                <Form.Check
                  key={o}
                  type="checkbox"
                  id={`cf-${f.key}-${o}`}
                  label={o}
                  checked={chosen.includes(o)}
                  onChange={(e) => set(f.key, e.target.checked ? [...chosen, o] : chosen.filter((x) => x !== o))}
                />
              ))}
            </div>
          );
        } else {
          control = <Form.Control type={f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : 'text'} value={value ?? ''} maxLength={f.type === 'text' ? 300 : undefined} onChange={(e) => set(f.key, e.target.value)} />;
        }
        return (
          <div key={f.key} className="crm-span-4">
            <FormField label={f.label} required={f.required} optional={!f.required} error={error} group={f.type === 'multiselect'} className="crm-form-field--flush">
              {control}
            </FormField>
          </div>
        );
      })}
    </>
  );
}

/** A saved value as plain text for the lead page. */
export function customValueText(field, value) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (Array.isArray(value)) return value.join(', ');
  return String(value);
}
