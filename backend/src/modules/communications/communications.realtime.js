// Tells every open CRM screen of the company that a conversation changed, so the inbox, an open thread and the
// unread badge update at once instead of waiting for the next refresh. The event carries only the lead id and the
// kind of change (never the message text): screens re-read the data through the normal, permission-checked API.
import { emitToCompany } from '../../realtime/index.js';

/** kind: 'received' | 'sent' | 'failed' | 'status' (delivery update) | 'read' */
export function announceConversation(companyId, leadId, kind) {
  emitToCompany(String(companyId), 'communication:changed', { leadId: String(leadId), kind });
}
