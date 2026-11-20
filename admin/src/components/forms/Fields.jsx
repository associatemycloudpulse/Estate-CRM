import Form from 'react-bootstrap/Form';
import { FormField } from './FormField';

/**
 * Labelled text input. `label` is required (every field needs a name for screen readers); `error` and `help`
 * are announced with the field. Any other prop (type, value, onChange, maxLength...) goes to the input.
 */
export function Input({ label, error, help, required, optional, hideLabel, className, ...rest }) {
  return (
    <FormField label={label} error={error} help={help} required={required} optional={optional} hideLabel={hideLabel} className={className}>
      <Form.Control {...rest} />
    </FormField>
  );
}

/**
 * Labelled select. Pass `options` as `[{ value, label }]` (or plain strings), plus an optional `placeholder`
 * shown as the empty choice.
 */
export function Select({ label, options = [], placeholder, error, help, required, optional, hideLabel, className, ...rest }) {
  return (
    <FormField label={label} error={error} help={help} required={required} optional={optional} hideLabel={hideLabel} className={className}>
      <Form.Select {...rest}>
        {placeholder !== undefined ? <option value="">{placeholder}</option> : null}
        {options.map((option) => {
          const { value, label: text, disabled } = typeof option === 'string' ? { value: option, label: option } : option;
          return (
            <option key={value} value={value} disabled={disabled}>
              {text}
            </option>
          );
        })}
      </Form.Select>
    </FormField>
  );
}
