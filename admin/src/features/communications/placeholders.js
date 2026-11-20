/** The {{placeholders}} a message may use, with example values for previews. Real values come from the lead when the message is sent. */
export const PLACEHOLDERS = ['name', 'firstName', 'leadCode', 'agent', 'company', 'project', 'property', 'siteVisitDate', 'bookingId', 'paymentDueDate'];

export const PLACEHOLDER_LABELS = {
  name: 'Customer name',
  firstName: 'First name',
  leadCode: 'Lead code',
  agent: 'Agent name',
  company: 'Company',
  project: 'Project',
  property: 'Property',
  siteVisitDate: 'Site visit date',
  bookingId: 'Booking ID',
  paymentDueDate: 'Payment due date',
};

export const SAMPLE_VALUES = {
  name: 'Riya Sharma',
  firstName: 'Riya',
  leadCode: 'LD-000123',
  agent: 'Amit Verma',
  company: 'Your company',
  project: 'Green Valley Residency',
  property: 'Green Valley A-101',
  siteVisitDate: '22 Nov 2026, 11:00 am',
  bookingId: 'BK-000045',
  paymentDueDate: '5 Dec 2026',
};

/** Which placeholders need a visit, booking or payment on the lead. */
export const FROM_RECORDS = ['project', 'property', 'siteVisitDate', 'bookingId', 'paymentDueDate'];

export const fillSample = (text) => String(text ?? '').replace(/\{\{\s*(\w+)\s*\}\}/g, (match, key) => SAMPLE_VALUES[key] ?? match);

/** Puts `token` where the caret is in `element` (or at the end), and returns the new text. */
export function insertAtCaret(element, current, token) {
  const start = element?.selectionStart ?? current.length;
  const end = element?.selectionEnd ?? current.length;
  return { value: `${current.slice(0, start)}${token}${current.slice(end)}`, caret: start + token.length };
}
