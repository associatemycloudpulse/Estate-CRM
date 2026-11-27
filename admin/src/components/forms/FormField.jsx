import { Children, cloneElement, isValidElement, useId } from 'react';
import Form from 'react-bootstrap/Form';
import './FormField.css';

/**
 * Label + control wiring with error/help announcements.
 */
export function FormField({
  label,
  children,
  error,
  help,
  preview,
  required = false,
  optional = false,
  hideLabel = false,
  group = false,
  className = '',
}) {
  const id = useId();
  const controlId = `${id}-control`;
  const labelId = `${id}-label`;
  const errorId = `${id}-error`;
  const helpId = `${id}-help`;
  const status = error ? 'error' : undefined;
  const describedBy = [error ? errorId : null, help ? helpId : null].filter(Boolean).join(' ') || undefined;

  const controlProps = {
    id: group ? undefined : controlId,
    'aria-invalid': error ? true : undefined,
    'aria-required': required || undefined,
    'aria-describedby': describedBy,
  };

  let control;
  if (typeof children === 'function') {
    const renderProps = group
      ? {
          'aria-labelledby': labelId,
          'aria-invalid': controlProps['aria-invalid'],
          'aria-required': controlProps['aria-required'],
          'aria-describedby': describedBy,
        }
      : controlProps;
    control = children(renderProps, { status });
  } else {
    control = Children.map(children, (child) => {
      if (!isValidElement(child)) return child;
      const existingDescribedBy = child.props['aria-describedby'];
      const mergedDescribedBy = [existingDescribedBy, describedBy].filter(Boolean).join(' ') || undefined;
      const extra = {
        ...controlProps,
        'aria-describedby': mergedDescribedBy,
      };
      if (status === 'error') {
        extra.className = [child.props.className, 'is-invalid'].filter(Boolean).join(' ');
      }
      return cloneElement(child, extra);
    });
  }

  return (
    <div className={`crm-form-field ${className}`}>
      <label id={labelId} htmlFor={group ? undefined : controlId} className={`form-label ${hideLabel ? 'visually-hidden' : ''}`}>
        {label}
        {required ? <span className="crm-form-field__required"> *</span> : null}
        {optional ? <span className="crm-form-field__optional"> (optional)</span> : null}
      </label>
      {control}
      {preview ? (
        <div className="crm-form-field__preview" aria-live="polite">
          {preview}
        </div>
      ) : null}
      {error ? (
        <div id={errorId} className="invalid-feedback crm-form-field__error" role="alert">
          {error}
        </div>
      ) : null}
      {help ? (
        <Form.Text id={helpId} muted>
          {help}
        </Form.Text>
      ) : null}
    </div>
  );
}
