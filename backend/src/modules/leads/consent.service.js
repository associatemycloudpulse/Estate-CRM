import { Lead } from './lead.model.js';
import { ConsentRecord } from './consent-record.model.js';
import { loadLead } from './lead.shared.js';

/**
 * Writes one consent decision to the history. Never throws: a failure to keep the evidence is logged, and must not stop
 * the opt-out itself from taking effect (the lead's own consent status is what every send checks).
 */
export async function recordConsent({ companyId, leadId, channel, status, source, recordedBy, note, address }) {
  try {
    let where = address;
    if (!where) {
      const lead = await Lead.findOne({ _id: leadId, companyId }).select('phoneNormalized email');
      where = channel === 'whatsapp' ? lead?.phoneNormalized : lead?.email;
    }
    await ConsentRecord.create({ companyId, leadId, channel, status, source, recordedBy, note, address: where });
  } catch (error) {
    console.error('[consent] could not record the decision', channel, status, error.message);
  }
}

/** The trail of consent decisions of a lead, newest first. */
export async function consentHistory({ req, id }) {
  const lead = await loadLead(req, id, { populate: false });
  const rows = await ConsentRecord.find({ companyId: req.companyId, leadId: lead._id }).sort({ createdAt: -1 }).limit(100).populate('recordedBy', 'name').lean();
  return rows.map((r) => ({ id: r._id.toString(), channel: r.channel, status: r.status, source: r.source, address: r.address ?? null, note: r.note ?? null, recordedByName: r.recordedBy?.name ?? null, at: r.createdAt }));
}
