import {
  Alarm,
  ArrowRightCircle,
  CashStack,
  ChatDots,
  ExclamationCircle,
  ExclamationTriangle,
  GeoAlt,
  JournalCheck,
  Lightning,
  Megaphone,
  PersonPlus,
  ShieldLock,
  TelephoneForward,
} from 'react-bootstrap-icons';

/** One icon per kind of notification; anything new falls back to the bell. Shared by the bell and the Notifications page. */
export const ICONS = {
  lead_assigned: PersonPlus,
  followup_assigned: TelephoneForward,
  followup_reminder: Alarm,
  followup_overdue: ExclamationTriangle,
  followup_escalated: ExclamationTriangle,
  visit_assigned: GeoAlt,
  visit_changed: GeoAlt,
  visit_reminder: GeoAlt,
  booking_event: JournalCheck,
  payment_overdue: CashStack,
  message_received: ChatDots,
  message_failed: ExclamationCircle,
  campaign_update: Megaphone,
  stage_changed: ArrowRightCircle,
  automation: Lightning,
  access_changed: ShieldLock,
};

/** "LD-000014 (automatic assignment)" -> the lead code and what follows it. Other text is shown as it is. */
export function leadLine(body) {
  const match = /^(LD-\d+)\s*(.*)$/.exec(body ?? '');
  return match ? { leadId: match[1], extra: match[2] } : { leadId: null, extra: body ?? '' };
}

/** The secondary line under a title: "Lead ID: LD-000014 (automatic assignment)" or the plain text. */
export function secondaryText(body) {
  const { leadId, extra } = leadLine(body);
  return leadId ? `Lead ID: ${leadId}${extra ? ` ${extra}` : ''}` : extra;
}
