// Values for the placeholders that come from a lead's visit, booking and payments (project, property, site visit date,
// booking ID, payment due date). They are looked up only when a template uses them. If the lead has no such record the
// send is refused with the reason: a customer must never receive "your visit is on  at ".
import { Booking } from '../bookings/booking.model.js';
import { Payment } from '../payments/payment.model.js';
import { Project } from '../projects/project.model.js';
import { Property } from '../properties/property.model.js';
import { getSettingsDocument } from '../settings/company-settings.service.js';
import { SiteVisit } from '../site-visits/site-visit.model.js';

export const CONTEXT_PLACEHOLDERS = ['project', 'property', 'siteVisitDate', 'bookingId', 'paymentDueDate'];

/** Why each one can be missing, in words an agent can act on. */
const MISSING = {
  project: 'a project (schedule a site visit, make a booking, or mark an interested project on the lead)',
  property: 'a property (schedule a site visit for a unit, or make a booking)',
  siteVisitDate: 'an upcoming site visit',
  bookingId: 'an active booking',
  paymentDueDate: 'an unpaid instalment',
};

function formatDay(date, timeZone) {
  return new Intl.DateTimeFormat('en-IN', { timeZone, day: 'numeric', month: 'short', year: 'numeric' }).format(date);
}
function formatDateTime(date, timeZone) {
  return new Intl.DateTimeFormat('en-IN', { timeZone, day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true }).format(date);
}

/** Returns `{ vars, missing }` for the placeholders in `needed` (a subset of CONTEXT_PLACEHOLDERS). */
export async function contextVars({ companyId, lead, needed }) {
  const wanted = needed.filter((k) => CONTEXT_PLACEHOLDERS.includes(k));
  if (!wanted.length) return { vars: {}, missing: [] };
  const { timezone } = await getSettingsDocument(companyId);
  const vars = {};

  const needsVisit = wanted.some((k) => ['project', 'property', 'siteVisitDate'].includes(k));
  const needsBooking = wanted.some((k) => ['project', 'property', 'bookingId', 'paymentDueDate'].includes(k));

  const visit = needsVisit
    ? await SiteVisit.findOne({ companyId, leadId: lead._id, status: { $in: ['scheduled', 'confirmed'] }, scheduledAt: { $gte: new Date() } }).sort({ scheduledAt: 1 })
    : null;
  const booking = needsBooking
    ? await Booking.findOne({ companyId, leadId: lead._id, isActive: true, status: { $in: ['reserved', 'confirmed'] } }).sort({ bookingDate: -1 })
    : null;

  if (wanted.includes('siteVisitDate') && visit) vars.siteVisitDate = formatDateTime(visit.scheduledAt, timezone);
  if (wanted.includes('bookingId') && booking) vars.bookingId = booking.bookingCode;

  if (wanted.includes('project')) {
    const project = visit?.projectId ? await Project.findById(visit.projectId).select('name') : null;
    let name = project?.name ?? booking?.propertySnapshot?.projectName;
    if (!name && lead.interestedProjectIds?.length) name = (await Project.findById(lead.interestedProjectIds[0]).select('name'))?.name;
    if (name) vars.project = name;
  }
  if (wanted.includes('property')) {
    const property = visit?.propertyId ? await Property.findById(visit.propertyId).select('title unitNumber') : null;
    const title = property ? `${property.title}${property.unitNumber ? ` (${property.unitNumber})` : ''}` : booking?.propertySnapshot?.title;
    if (title) vars.property = title;
  }
  if (wanted.includes('paymentDueDate') && booking) {
    const next = await Payment.findOne({ companyId, bookingId: booking._id, status: { $in: ['pending', 'partial', 'overdue'] }, 'waived.at': { $exists: false } }).sort({ dueDate: 1 });
    if (next) vars.paymentDueDate = formatDay(next.dueDate, timezone);
  }

  const missing = wanted.filter((k) => !vars[k]);
  return { vars, missing: missing.map((k) => ({ key: k, need: MISSING[k] })) };
}

/** Throws-free helper for callers: a sentence for the first missing value, or null. */
export function missingMessage(missing) {
  if (!missing.length) return null;
  const list = missing.map((m) => `{{${m.key}}} needs ${m.need}`).join('; ');
  return `This message cannot be sent yet: ${list}.`;
}
