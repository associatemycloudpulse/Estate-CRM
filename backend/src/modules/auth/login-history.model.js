import mongoose from 'mongoose';

/** Why a sign-in attempt ended the way it did. `ok` is the only success. */
export const LOGIN_OUTCOMES = ['ok', 'invalid_credentials', 'locked', 'inactive', 'company_suspended'];

/**
 * One row per sign-in attempt (successful or not). Append-only: rows are never edited, and expire after a year.
 * `userId` is empty when the email matched nobody, so guessing attempts are still visible to admins via `email`.
 */
const loginHistorySchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    email: { type: String, trim: true, lowercase: true, maxlength: 254 },
    outcome: { type: String, enum: LOGIN_OUTCOMES, required: true },
    success: { type: Boolean, required: true },
    ip: String,
    userAgent: { type: String, maxlength: 500 },
    device: String, // short readable label, e.g. "Chrome on Windows"
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

loginHistorySchema.index({ companyId: 1, userId: 1, createdAt: -1 });
loginHistorySchema.index({ companyId: 1, createdAt: -1 });
loginHistorySchema.index({ createdAt: 1 }, { expireAfterSeconds: 365 * 24 * 60 * 60 });

export const LoginHistory = mongoose.model('LoginHistory', loginHistorySchema);
