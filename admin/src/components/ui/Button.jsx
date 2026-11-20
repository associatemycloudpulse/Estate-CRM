import { useId } from 'react';
import BootstrapButton from 'react-bootstrap/Button';
import OverlayTrigger from 'react-bootstrap/OverlayTrigger';
import Spinner from 'react-bootstrap/Spinner';
import Tooltip from 'react-bootstrap/Tooltip';
import './Button.css';

/** Our variant names → Bootstrap's. Colours come from theme/bootstrap-theme.css. */
const VARIANTS = {
  primary: 'primary',
  default: 'outline-secondary',
  ghost: 'ghost',
  link: 'link',
  danger: 'danger',
  'danger-outline': 'outline-danger',
};

/**
 * The app's button. Adds a loading state and a leading icon to React
 * Bootstrap's Button; every other prop (onClick, type, size, as, to…) passes
 * straight through.
 *
 * @param {{ variant?: keyof typeof VARIANTS, size?: 'sm'|'lg', loading?: boolean, icon?: import('react').ReactNode }} props
 */
export function Button({ variant = 'default', loading = false, icon, disabled, children, ...rest }) {
  // A router <Link> styled as a button is still a link for assistive tech.
  const linkRole = rest.to !== undefined ? { role: 'link' } : {};
  return (
    <BootstrapButton variant={VARIANTS[variant]} disabled={disabled || loading} aria-busy={loading || undefined} {...rest} {...linkRole}>
      {loading ? <Spinner as="span" animation="border" size="sm" aria-hidden="true" /> : icon}
      {children}
    </BootstrapButton>
  );
}

/**
 * Icon-only button. `label` is required: it names the button for screen
 * readers and is shown as a tooltip.
 */
export function IconButton({ label, icon, className = '', tooltipPlacement = 'bottom', ...rest }) {
  const tooltipId = useId();
  return (
    <OverlayTrigger placement={tooltipPlacement} overlay={<Tooltip id={tooltipId}>{label}</Tooltip>}>
      <Button variant="ghost" aria-label={label} className={`crm-icon-button ${className}`} icon={icon} {...rest} />
    </OverlayTrigger>
  );
}
