// HTTP layer for sign-in, session refresh, profile and password flows. Token and lockout logic is in auth.service.js.
import * as authService from './auth.service.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { clearRefreshCookie } from './refresh-token.service.js';
import * as avatar from './avatar.service.js';
import * as recovery from './account-recovery.service.js';
import * as sessions from './sessions.service.js';

export const login = asyncHandler(async (req, res) => {
  const result = await authService.login({
    email: req.body?.email,
    password: req.body?.password,
    req,
    res,
  });
  res.json(result);
});

export const refresh = asyncHandler(async (req, res) => {
  const result = await authService.refresh({ req, res });
  res.json(result);
});

export const logout = asyncHandler(async (req, res) => {
  const result = await authService.logout({ req, res });
  res.json(result);
});

export const logoutAll = asyncHandler(async (req, res) => {
  res.json(await authService.logoutAll({ req, res }));
});

export const activity = asyncHandler(async (req, res) => {
  res.json(await authService.recordActivity({ req }));
});

export const me = asyncHandler(async (req, res) => {
  const result = await authService.me({ user: req.user, permissions: req.permissions });
  res.json(result);
});

export const forgotPassword = asyncHandler(async (req, res) => {
  res.json(await recovery.forgotPassword({ email: req.body.email, req }));
});

export const resetPassword = asyncHandler(async (req, res) => {
  res.json(await recovery.resetPassword({ token: req.body.token, password: req.body.password, req }));
});

export const verifyEmail = asyncHandler(async (req, res) => {
  res.json(await recovery.verifyEmail({ token: req.body.token, req }));
});

/** Emails the signed-in user a fresh verification link. */
export const resendVerification = asyncHandler(async (req, res) => {
  res.json({ data: await recovery.sendVerificationEmail(req.user) });
});

export const updateProfile = asyncHandler(async (req, res) => {
  res.json({ data: await authService.updateProfile({ req, body: req.body }) });
});

export const setAvatar = asyncHandler(async (req, res) => {
  res.json({ data: await avatar.setAvatar({ req, file: req.file }) });
});

export const clearAvatar = asyncHandler(async (req, res) => {
  res.json({ data: await avatar.clearAvatar({ req }) });
});

export const getAvatar = asyncHandler(async (req, res) => {
  const { stream, mimeType, size } = await avatar.openAvatar({ req });
  res.setHeader('Content-Type', mimeType);
  res.setHeader('Content-Length', size);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  // The URL carries ?v=<version>, so a cached copy is replaced as soon as the picture changes.
  res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
  stream.on('error', () => res.destroy());
  stream.pipe(res);
});

export const changePassword = asyncHandler(async (req, res) => {
  res.json({ data: await authService.changePassword({ req, body: req.body }) });
});

/* Sessions and sign-in history of the signed-in user. */

export const listSessions = asyncHandler(async (req, res) => {
  const data = await sessions.listSessions({ companyId: req.companyId, userId: req.user._id, currentFamilyId: req.sessionId });
  res.json({ data });
});

export const revokeSession = asyncHandler(async (req, res) => {
  await sessions.revokeSession({ companyId: req.companyId, userId: req.user._id, sessionId: req.params.sessionId });
  await sessions.auditSessionEnd({ req, target: req.user, summary: 'Signed out a device' });
  const ownSession = req.params.sessionId === req.sessionId;
  if (ownSession) clearRefreshCookie(res);
  res.json({ data: { ok: true, signedOut: ownSession } });
});

export const revokeOtherSessions = asyncHandler(async (req, res) => {
  const ended = await sessions.revokeSessions({ companyId: req.companyId, userId: req.user._id, exceptSessionId: req.sessionId });
  await sessions.auditSessionEnd({ req, target: req.user, summary: `Signed out ${ended} other device(s)` });
  res.json({ data: { ended } });
});

export const loginHistory = asyncHandler(async (req, res) => {
  res.json({ data: await sessions.listLoginHistory({ companyId: req.companyId, userId: req.user._id, limit: req.validated.query.limit }) });
});

