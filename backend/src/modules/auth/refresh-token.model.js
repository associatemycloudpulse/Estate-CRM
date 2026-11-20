import mongoose from 'mongoose';

const refreshTokenSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    subjectType: { type: String, enum: ['user', 'customer'], required: true },
    subjectId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    tokenHash: { type: String, required: true, unique: true },
    familyId: { type: String, required: true, index: true },
    userAgent: String,
    device: String,
    sessionStartedAt: Date, // when this sign-in began; rotation keeps it, so it is the same for the whole family
    ip: String,
    expiresAt: { type: Date, required: true },
    revokedAt: Date,
    revokedReason: String,
    replacedByHash: String,
  },
  { timestamps: true },
);

refreshTokenSchema.index({ familyId: 1, createdAt: -1 }); // newest token of a session (access-token liveness check)
refreshTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const RefreshToken = mongoose.model('RefreshToken', refreshTokenSchema);
