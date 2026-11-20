import { Router } from 'express';
import { requireAuth } from '../../middlewares/auth.middleware.js';
import { requireCsrf } from '../../middlewares/csrf.middleware.js';
import { authLimiter, loginIdentityLimiter, refreshLimiter } from '../../middlewares/rate-limit.middleware.js';
import { uploadAvatar } from '../../middlewares/upload.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import * as authController from './auth.controller.js';
import { changePasswordBody, forgotPasswordBody, loginBody, loginHistoryQuery, resetPasswordBody, sessionParams, updateProfileBody, verifyEmailBody } from './auth.validator.js';

// Mounted at /api/v1/auth (see routes/index.js).
const router = Router();

router.post('/login', authLimiter, loginIdentityLimiter, validate({ body: loginBody }), authController.login); // POST /api/v1/auth/login: email + password, starts a session (refresh + CSRF cookies)
// refresh and logout are authenticated by the cookie alone, so they also require the CSRF header (see csrf.middleware.js)
router.post('/refresh', refreshLimiter, requireCsrf, authController.refresh); // POST /api/v1/auth/refresh: new access token from refresh cookie
router.post('/logout', refreshLimiter, requireCsrf, authController.logout); // POST /api/v1/auth/logout: end this session
router.get('/me', requireAuth, authController.me); // GET /api/v1/auth/me: current user + permissions
router.patch('/profile', requireAuth, validate({ body: updateProfileBody }), authController.updateProfile); // PATCH /api/v1/auth/profile: own name/phone
router.get('/avatar', requireAuth, authController.getAvatar); // GET /api/v1/auth/avatar: my profile photo (404 when none)
router.post('/avatar', requireAuth, uploadAvatar, authController.setAvatar); // POST /api/v1/auth/avatar: upload my square profile photo (multipart field "file")
router.delete('/avatar', requireAuth, authController.clearAvatar); // DELETE /api/v1/auth/avatar: remove my profile photo
router.post('/change-password', requireAuth, authLimiter, validate({ body: changePasswordBody }), authController.changePassword); // POST /api/v1/auth/change-password
router.post('/forgot-password', authLimiter, validate({ body: forgotPasswordBody }), authController.forgotPassword); // POST /api/v1/auth/forgot-password: send reset link
router.post('/reset-password', authLimiter, validate({ body: resetPasswordBody }), authController.resetPassword); // POST /api/v1/auth/reset-password: set new password via token
router.post('/verify-email', authLimiter, validate({ body: verifyEmailBody }), authController.verifyEmail); // POST /api/v1/auth/verify-email: confirm email via token
router.post('/resend-verification', requireAuth, authLimiter, authController.resendVerification); // POST /api/v1/auth/resend-verification: email me a new verification link

// Sessions: one per sign-in. Users manage their own; admins manage anyone's under /users/:id/sessions.
router.post('/activity', requireAuth, authController.activity); // POST /api/v1/auth/activity: genuine user activity heartbeat (resets the idle clock)
router.post('/sessions/logout-all', requireAuth, authController.logoutAll); // POST /api/v1/auth/sessions/logout-all: sign out of every device, this one included
router.get('/sessions', requireAuth, authController.listSessions); // GET /api/v1/auth/sessions: my active sessions
router.post('/sessions/revoke-others', requireAuth, authController.revokeOtherSessions); // POST /api/v1/auth/sessions/revoke-others: sign out everywhere else
router.delete('/sessions/:sessionId', requireAuth, validate({ params: sessionParams }), authController.revokeSession); // DELETE /api/v1/auth/sessions/:sessionId: sign out one device
router.get('/login-history', requireAuth, validate({ query: loginHistoryQuery }), authController.loginHistory); // GET /api/v1/auth/login-history: my sign-in attempts

export default router;
