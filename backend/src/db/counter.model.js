import mongoose from 'mongoose';

const counterSchema = new mongoose.Schema({
  companyId: { type: mongoose.Schema.Types.ObjectId, required: true },
  key: { type: String, required: true },
  seq: { type: Number, default: 0 },
});

counterSchema.index({ companyId: 1, key: 1 }, { unique: true });

const Counter = mongoose.model('Counter', counterSchema);

/** Atomically returns the next number for a per-company sequence (e.g. lead codes). */
export async function nextSequence(companyId, key) {
  const doc = await Counter.findOneAndUpdate(
    { companyId, key },
    { $inc: { seq: 1 } },
    { new: true, upsert: true, setDefaultsOnInsert: true },
  );
  return doc.seq;
}
