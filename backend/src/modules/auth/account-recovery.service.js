// Forgot / reset password and email verification. Every link carries a random token; only its SHA-256 is stored,
// so a leaked database cannot be used to reset anyone's password.
import bcrypt from 'bcryptjs';
import { AppError } from '../../utils/AppError.js';
import { randomToken, sha256 } from '../../utils/crypto.js';
import { runInBackground } from '../../utils/background.js';
import { writeAudit } from '../audit-logs/audit.service.js';
import { passwordChangedMail, resetPasswordMail, verifyEmailMail } from '../mail/mail.templates.js';
import { sendMail } from '../mail/mailer.service.js';
import { User } from '../users/user.model.js';
import { revokeAllUserSessions } from './refresh-token.service.js';

export const RESET_TTL_MINUTES = 60;
export const VERIFY_TTL_HOURS = 24;
/** Minimum gap between two emails of the same kind to one person: stops the form being used to flood an inbox. */
export const RESEND_COOLDOWN_MS = 60 * 1000;

const tooSoon = () => new AppError('Please wait a minute before asking again', { status: 429, code: 'TOO_SOON' });
const invalidToken = (what) => new AppError(`This ${what} link is invalid or has expired`, { status: 400, code: 'INVALID_TOKEN' });
const recent = (date) => Boolean(date) && Date.now() - new Date(date).getTime() < RESEND_COOLDOWN_MS;

/* ------------------------------------------------------------------ forgot / reset */

/**
 * Starts a password reset. The answer is always the same, whether or not the email belongs to anyone and
 * whatever happens next (inactive account, mail trouble), so this cannot be used to find out who has an account.
 * Everything after the lookup runs in the background, so the response time does not give it away either.
 */
export async function forgotPassword({ email, req }) {
  const normalized = String(email || '').trim().toLowerCase();
  const user = await User.findOne({ email: normalized }).select('name email status companyId passwordReset.requestedAt');

  if (user && user.status === 'active') {
    runInBackground(async () => {
      if (recent(user.passwordReset?.requestedAt)) return; // one email a minute is enough
      const raw = randomToken(24);
      await User.updateOne(
        { _id: user._id },
        { $set: { passwordReset: { tokenHash: sha256(raw), expiresAt: new Date(Date.now() + RESET_TTL_MINUTES * 60 * 1000), requestedAt: new Date() } } },
      );
      await sendMail({ to: user.email, ...resetPasswordMail({ name: user.name, token: raw, minutes: RESET_TTL_MINUTES }) });
      await writeAudit({ req, companyId: user.companyId, actor: user, action: 'auth.password_reset_requested', entityType: 'User', entityId: user._id, summary: 'Asked for a password reset email' });
    }, 'forgot-password');
  }

  return { data: { ok: true, message: 'If that email belongs to an account, a reset link has been sent.' } };
}

/**
 * Sets a new password from an emailed token. The token is claimed atomically, so it works exactly once even if two
 * requests arrive together. Success ends every session and clears any lockout.
 */
export async function resetPassword({ token, password, req }) {
  const claimed = await User.findOneAndUpdate(
    { 'passwordReset.tokenHash': sha256(token), 'passwordReset.expiresAt': { $gt: new Date() } },
    { $unset: { passwordReset: 1 } },
  );
  if (!claimed || claimed.status !== 'active') throw invalidToken('password reset');

  const now = new Date();
  await User.updateOne(
    { _id: claimed._id },
    {
      $set: {
        passwordHash: await bcrypt.hash(password, 12),
        passwordChangedAt: now,
        failedLoginCount: 0,
        // Reaching the inbox proves ownership of the address.
        ...(claimed.emailVerifiedAt ? {} : { emailVerifiedAt: now }),
      },
      $unset: { lockedUntil: 1 },
    },
  );
  await revokeAllUserSessions(claimed._id, 'password_reset');
  await writeAudit({ req, companyId: claimed.companyId, actor: claimed, action: 'auth.password_reset', entityType: 'User', entityId: claimed._id, summary: 'Reset password from an emailed link' });
  runInBackground(() => sendMail({ to: claimed.email, ...passwordChangedMail({ name: claimed.name }) }), 'password-changed-mail');
  return { data: { ok: true } };
}

/* ------------------------------------------------------------ email verification */

/**
 * Emails a fresh verification link to `user`. Waits for the send so the caller learns whether it worked:
 * returns `{ sent, delivery }` where delivery is 'sent', 'not_configured' or 'test'. Throws TOO_SOON inside the cooldown.
 */
export async function sendVerificationEmail(user) {
  const fresh = await User.findById(user._id).select('name email emailVerifiedAt emailVerification.requestedAt');
  if (fresh.emailVerifiedAt) throw new AppError('This email address is already verified', { status: 409, code: 'ALREADY_VERIFIED' });
  if (recent(fresh.emailVerification?.requestedAt)) throw tooSoon();

  const raw = randomToken(24);
  await User.updateOne(
    { _id: fresh._id },
    { $set: { emailVerification: { tokenHash: sha256(raw), expiresAt: new Date(Date.now() + VERIFY_TTL_HOURS * 60 * 60 * 1000), requestedAt: new Date() } } },
  );
  try {
    const { delivery } = await sendMail({ to: fresh.email, ...verifyEmailMail({ name: fresh.name, token: raw, hours: VERIFY_TTL_HOURS }) });
    return { sent: delivery !== 'not_configured', delivery };
  } catch (error) {
    console.error('[mail] verification email failed', error?.message ?? error);
    throw new AppError('The email could not be sent. Try again later.', { status: 502, code: 'MAIL_FAILED' });
  }
}

/** Best-effort verification email for a new account: never fails the request that created it. */
export function sendVerificationInBackground(user) {
  runInBackground(() => sendVerificationEmail(user), 'verification-mail');
}

/**
 * Confirms an email from its link. The link stays usable until it expires: opening it twice (a mail scanner
 * following links, a double click, a browser retry) must not show an error for an address that is verified.
 */
export async function verifyEmail({ token, req }) {
  const user = await User.findOne({
    'emailVerification.tokenHash': sha256(token),
    'emailVerification.expiresAt': { $gt: new Date() },
  });
  if (!user) throw invalidToken('verification');

  if (!user.emailVerifiedAt) {
    await User.updateOne({ _id: user._id, emailVerifiedAt: null }, { $set: { emailVerifiedAt: new Date() } });
    await writeAudit({ req, companyId: user.companyId, actor: user, action: 'auth.email_verified', entityType: 'User', entityId: user._id, summary: 'Verified email address' });
  }
  return { data: { ok: true } };
}
