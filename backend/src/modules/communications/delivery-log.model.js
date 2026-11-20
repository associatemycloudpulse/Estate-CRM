// One row per thing that happened to a message at a provider: an attempt that failed, a retry that was scheduled,
// the provider accepting it, and each delivery report that comes back. It is the evidence behind the "Failure logs"
// screen. It is written, never edited, and kept for 180 days. Messages sent as a connection test have no
// communication or lead, only the provider message id.
import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

export const DELIVERY_EVENTS = ['simulated', 'sent', 'delivered', 'read', 'failed', 'retry_scheduled', 'bounced', 'complained'];
export const DELIVERY_SOURCES = ['send', 'retry', 'webhook', 'test'];

const deliveryLogSchema = new mongoose.Schema(
  {
    companyId: { type: ObjectId, ref: 'Company', required: true },
    communicationId: { type: ObjectId, ref: 'Communication' },
    leadId: { type: ObjectId, ref: 'Lead' },
    channel: { type: String, enum: ['whatsapp', 'email'], required: true },
    // Who carried (or would have carried) the message: whatsapp, resend, smtp, or simulated.
    provider: { type: String, required: true },
    event: { type: String, enum: DELIVERY_EVENTS, required: true },
    source: { type: String, enum: DELIVERY_SOURCES, required: true },
    attempt: Number,
    providerMessageId: String,
    errorCode: { type: String, maxlength: 60 },
    error: { type: String, maxlength: 300 },
    createdAt: { type: Date, default: Date.now, expires: 180 * 24 * 60 * 60 },
  },
  { versionKey: false },
);

deliveryLogSchema.index({ companyId: 1, createdAt: -1 });
deliveryLogSchema.index({ companyId: 1, event: 1, createdAt: -1 });
deliveryLogSchema.index({ companyId: 1, communicationId: 1, createdAt: 1 });

export const DeliveryLog = mongoose.model('DeliveryLog', deliveryLogSchema);

/** Records one delivery event. Never throws: a logging problem must not turn a sent message into an error. */
export async function logDelivery(entry) {
  try {
    await DeliveryLog.create({ ...entry, error: entry.error?.slice(0, 300) });
  } catch (error) {
    console.error('[delivery-log] could not write', error.message);
  }
}
