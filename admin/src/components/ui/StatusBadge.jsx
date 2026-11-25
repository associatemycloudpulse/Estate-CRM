import { useUiStore } from '@/store/ui.store';
import { readableCustomBadgeColor } from '@/components/ui/readableBadgeColor';
import './StatusBadge.css';

/**
 * The status dimensions in the requirements are separate fields and must
 * never share one colour map, so each has its own domain here.
 * Keys match the enum values in docs/DATA_ARCHITECTURE.md.
 */
export const STATUS_PRESETS = {
  /** Lead pipeline stage category (stage names are configurable; categories are fixed). */
  leadStage: {
    open: { label: 'Open', tone: 'info' },
    won: { label: 'Won', tone: 'success' },
    lost: { label: 'Lost', tone: 'danger' },
    cancelled: { label: 'Cancelled', tone: 'neutral' },
  },
  leadPriority: {
    hot: { label: 'Hot', tone: 'danger' },
    warm: { label: 'Warm', tone: 'warning' },
    cold: { label: 'Cold', tone: 'info' },
    not_assessed: { label: 'Not assessed', tone: 'neutral' },
  },
  followUp: {
    pending: { label: 'Pending', tone: 'info' },
    overdue: { label: 'Overdue', tone: 'danger' },
    completed: { label: 'Completed', tone: 'success' },
    cancelled: { label: 'Cancelled', tone: 'neutral' },
  },
  siteVisit: {
    scheduled: { label: 'Scheduled', tone: 'info' },
    confirmed: { label: 'Confirmed', tone: 'accent' },
    completed: { label: 'Completed', tone: 'success' },
    cancelled: { label: 'Cancelled', tone: 'neutral' },
    no_show: { label: 'No-show', tone: 'danger' },
  },
  property: {
    available: { label: 'Available', tone: 'success' },
    reserved: { label: 'Reserved', tone: 'warning' },
    booked: { label: 'Booked', tone: 'accent' },
    sold: { label: 'Sold', tone: 'info' },
    unavailable: { label: 'Unavailable', tone: 'neutral' },
  },
  booking: {
    reserved: { label: 'Reserved', tone: 'warning' },
    confirmed: { label: 'Confirmed', tone: 'success' },
    cancelled: { label: 'Cancelled', tone: 'danger' },
    expired: { label: 'Expired', tone: 'neutral' },
  },
  payment: {
    pending: { label: 'Pending', tone: 'neutral' },
    partial: { label: 'Partial', tone: 'warning' },
    paid: { label: 'Paid', tone: 'success' },
    overdue: { label: 'Overdue', tone: 'danger' },
    refunded: { label: 'Refunded', tone: 'info' },
  },
  /** Delivery state of one WhatsApp/email message. */
  message: {
    queued: { label: 'Sending', tone: 'neutral' },
    sent: { label: 'Sent', tone: 'info' },
    delivered: { label: 'Delivered', tone: 'success' },
    read: { label: 'Read', tone: 'success' },
    failed: { label: 'Failed', tone: 'danger' },
    received: { label: 'Received', tone: 'neutral' },
    /** Recorded in simulated mode: nothing was sent and it will never be delivered. */
    simulated: { label: 'Simulated, not sent', tone: 'warning' },
    bounced: { label: 'Bounced', tone: 'danger' },
  },
  /** One entry in the provider delivery log. */
  deliveryEvent: {
    simulated: { label: 'Simulated', tone: 'warning' },
    sent: { label: 'Accepted', tone: 'info' },
    delivered: { label: 'Delivered', tone: 'success' },
    read: { label: 'Read', tone: 'success' },
    failed: { label: 'Failed', tone: 'danger' },
    retry_scheduled: { label: 'Retry scheduled', tone: 'warning' },
    bounced: { label: 'Bounced', tone: 'danger' },
    complained: { label: 'Spam complaint', tone: 'danger' },
  },
  /** WhatsApp's verdict on an approved message template. */
  templateApproval: {
    unverified: { label: 'Not checked', tone: 'neutral' },
    pending: { label: 'Awaiting approval', tone: 'warning' },
    approved: { label: 'Approved', tone: 'success' },
    rejected: { label: 'Rejected', tone: 'danger' },
    paused: { label: 'Paused', tone: 'warning' },
  },
  /** A bulk campaign's state. */
  campaign: {
    draft: { label: 'Draft', tone: 'neutral' },
    scheduled: { label: 'Scheduled', tone: 'info' },
    running: { label: 'Running', tone: 'accent' },
    paused: { label: 'Paused', tone: 'warning' },
    completed: { label: 'Completed', tone: 'success' },
    cancelled: { label: 'Cancelled', tone: 'neutral' },
  },
  /** What became of one call a provider made to our webhook. */
  webhookEvent: {
    received: { label: 'Processing', tone: 'neutral' },
    processed: { label: 'Processed', tone: 'success' },
    failed: { label: 'Failed', tone: 'danger' },
    rejected: { label: 'Rejected', tone: 'danger' },
  },
  /** One automation run, and what one of its actions did (test runs say what WOULD happen). */
  automation: {
    queued: { label: 'Queued', tone: 'neutral' },
    running: { label: 'Running', tone: 'accent' },
    succeeded: { label: 'Succeeded', tone: 'success' },
    partially_failed: { label: 'Partly failed', tone: 'warning' },
    failed: { label: 'Failed', tone: 'danger' },
    skipped: { label: 'Skipped', tone: 'neutral' },
    done: { label: 'Done', tone: 'success' },
    would_run: { label: 'Would run', tone: 'info' },
    would_skip: { label: 'Would skip', tone: 'warning' },
  },
  /** The advisory lead score band. It is separate from the pipeline stage and from Hot / Warm / Cold. */
  leadScore: {
    high: { label: 'High score', tone: 'success' },
    medium: { label: 'Medium score', tone: 'warning' },
    low: { label: 'Low score', tone: 'neutral' },
  },
  integration: {
    connected: { label: 'Connected', tone: 'success' },
    disconnected: { label: 'Not connected', tone: 'neutral' },
    error: { label: 'Error', tone: 'danger' },
  },
  user: {
    invited: { label: 'Invited', tone: 'info' },
    active: { label: 'Active', tone: 'success' },
    inactive: { label: 'Inactive', tone: 'neutral' },
  },
};

/** Label and tone for a status value; unknown values get a readable neutral badge. */
export function resolveStatus(domain, value) {
  const preset = STATUS_PRESETS[domain]?.[value];
  if (preset) return preset;
  const text = String(value).replace(/[_-]+/g, ' ').trim();
  return { label: text.charAt(0).toUpperCase() + text.slice(1), tone: 'neutral' };
}

/**
 * Pill showing a status. Either pass `domain` + `value` to use a preset
 * (`<StatusBadge domain="payment" value="overdue" />`) or pass `tone` and
 * children for a one-off label. Optional `color` tints the badge with a stage colour.
 *
 * @param {{ domain?: keyof typeof STATUS_PRESETS, value?: string, tone?: string, color?: string, variant?: 'soft'|'solid'|'outline', size?: 'sm'|'md', dot?: boolean, title?: string }} props
 */
export function StatusBadge({
  domain,
  value,
  tone,
  color,
  variant = 'soft',
  size = 'md',
  dot = true,
  title,
  className = '',
  children,
}) {
  // Re-resolve when light/dark (or palette) changes — surfaces live on <html> CSS vars.
  const themeId = useUiStore((s) => s.themeId);
  const preset = domain ? resolveStatus(domain, value) : null;
  // Soft badges paint the stage colour as text — ensure it stays readable on the current surface.
  const badgeColor = color && variant !== 'solid' ? readableCustomBadgeColor(color, themeId) : color;
  const classes = [
    'crm-badge',
    size === 'sm' && 'crm-badge--sm',
    variant !== 'soft' && `crm-badge--${variant}`,
    color && 'crm-badge--custom',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <span
      className={classes}
      data-tone={tone ?? preset?.tone ?? 'neutral'}
      title={title ?? (typeof children === 'string' ? undefined : preset?.label)}
      style={badgeColor ? { '--crm-badge-color': badgeColor } : undefined}
    >
      {dot ? <span className="crm-badge__dot" aria-hidden="true" /> : null}
      <span className="crm-badge__label">{children ?? preset?.label}</span>
    </span>
  );
}
