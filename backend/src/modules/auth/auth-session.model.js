import mongoose from 'mongoose';

/**
 * The session registry: one row per sign-in. The access token carries the session id (`sid`), and every protected request
 * is checked against this row, so the server (not the browser) decides when a session is over.
 *
 *  - lastActivityAt     moves only on genuine user activity (sign-in and the admin's activity heartbeat), never on token
 *                       refresh or background polling. Idle for SESSION_IDLE_MINUTES ends the session.
 *  - absoluteExpiresAt  fixed at sign-in (SESSION_ABSOLUTE_HOURS); activity never extends it.
 *  - revokedAt          set the moment the session is ended (logout, revoke, password change, timeout): there is no waiting
 *                       for a database clean-up to enforce it.
 *
 * sessionId is a random UUID used as a handle in the API. It is not a credential: signing in needs the signed access token or
 * the refresh cookie, neither of which is ever stored or returned here.
 */
const authSessionSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    sessionId: { type: String, required: true, unique: true },
    device: String,
    userAgent: String,
    ip: String,
    lastActivityAt: { type: Date, required: true },
    absoluteExpiresAt: { type: Date, required: true },
    revokedAt: Date,
    revokedReason: String, // logout, revoked_by_user, revoked_by_admin, password_changed, idle_timeout, absolute_timeout, ...
    purgeAt: { type: Date, required: true }, // housekeeping only: rows are deleted long after they stopped being valid
  },
  { timestamps: true },
);

authSessionSchema.index({ userId: 1, revokedAt: 1, absoluteExpiresAt: 1 }); // a person's active sessions
authSessionSchema.index({ purgeAt: 1 }, { expireAfterSeconds: 0 });

export const AuthSession = mongoose.model('AuthSession', authSessionSchema);
