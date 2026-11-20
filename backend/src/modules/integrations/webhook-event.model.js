// Every call a provider makes to us, and what became of it. It does two jobs:
//  1. Claims event ids so a webhook that is delivered twice (providers retry) is processed once. The unique index on
//     (provider, eventId) is the claim: the first insert wins. A claim that failed can be taken again when the provider
//     re-sends the event; a processed one never can.
//  2. Gives admins a visible record: when the last call arrived, which were rejected (bad signature, stale), which failed.
// Rows expire after 30 days. Only a hash of the body is kept, never the body itself.
import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

export const WEBHOOK_RESULTS = ['received', 'processed', 'failed', 'rejected'];
export const WEBHOOK_KINDS = ['request', 'message', 'status', 'lead'];

const webhookEventSchema = new mongoose.Schema(
  {
    companyId: { type: ObjectId, ref: 'Company' },
    provider: { type: String, required: true },
    eventId: { type: String, required: true },
    kind: { type: String, enum: WEBHOOK_KINDS, default: 'request' },
    result: { type: String, enum: WEBHOOK_RESULTS, default: 'received' },
    error: { type: String, maxlength: 300 },
    payloadHash: String,
    attempts: { type: Number, default: 1 },
    duplicates: { type: Number, default: 0 },
    createdAt: { type: Date, default: Date.now, expires: 30 * 24 * 60 * 60 },
    processedAt: Date,
  },
  { versionKey: false },
);

webhookEventSchema.index({ provider: 1, eventId: 1 }, { unique: true });
webhookEventSchema.index({ companyId: 1, createdAt: -1 });

export const WebhookEvent = mongoose.model('WebhookEvent', webhookEventSchema);

/** True when this call claimed the event (process it), false when it was already seen (skip it). */
export async function claimEvent(provider, eventId, meta = {}) {
  try {
    await WebhookEvent.create({ provider, eventId: String(eventId), result: 'received', ...meta });
    return true;
  } catch (error) {
    if (error.code !== 11000) throw error;
  }
  // Already known. A failed earlier attempt may be taken over (the provider is retrying); anything else is a duplicate.
  const retried = await WebhookEvent.findOneAndUpdate(
    { provider, eventId: String(eventId), result: 'failed' },
    { $set: { result: 'received' }, $unset: { error: 1 }, $inc: { attempts: 1 } },
  );
  if (retried) return true;
  await WebhookEvent.updateOne({ provider, eventId: String(eventId) }, { $inc: { duplicates: 1 } });
  return false;
}

export async function completeEvent(provider, eventId) {
  await WebhookEvent.updateOne({ provider, eventId: String(eventId) }, { $set: { result: 'processed', processedAt: new Date() } });
}

/** Marks a claim as failed so the provider's retry is accepted. The reason stays visible to admins. */
export async function releaseEvent(provider, eventId, reason) {
  await WebhookEvent.updateOne(
    { provider, eventId: String(eventId) },
    { $set: { result: 'failed', error: String(reason ?? 'Processing failed').slice(0, 300) } },
  );
}

/** Notes a call that was refused (bad signature, stale, integration off). It has no claim, so it never blocks anything. */
export async function recordRejected({ provider, companyId, kind = 'request', reason }) {
  try {
    await WebhookEvent.create({
      provider,
      companyId,
      kind,
      result: 'rejected',
      error: String(reason).slice(0, 300),
      eventId: `rejected:${new mongoose.Types.ObjectId().toString()}`,
    });
  } catch (error) {
    console.error('[webhook] could not record rejected call', error.message);
  }
}
