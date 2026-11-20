import { z } from 'zod';
import { passwordSchema } from '../../helpers/common.validator.js';

/** Body for PATCH /auth/profile: own name and/or phone (at least one field). */
export const updateProfileBody = z
  .object({
    name: z.string().trim().min(2).max(100),
    phone: z.union([z.string().trim().min(7).max(20).regex(/^[+\d][\d\s()-]*$/, 'Invalid phone number'), z.null()]),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');

/** Body for POST /auth/change-password: current password + a new one (8+ chars, letter and number). */
export const changePasswordBody = z.object({
  currentPassword: z.string().min(1, 'Enter your current password'),
  newPassword: passwordSchema,
});

/** Body for POST /auth/login. Text only: anything else (an object, a number) must never reach the password check. */
export const loginBody = z.object({
  email: z.string().trim().min(1, 'Enter your email').max(254),
  password: z.string().min(1, 'Enter your password').max(1000),
});

/** Params for DELETE /auth/sessions/:sessionId (a session id is a UUID). */
export const sessionParams = z.object({ sessionId: z.string().uuid('Invalid session id') });

/** Query for the sign-in history lists. */
export const loginHistoryQuery = z.object({ limit: z.coerce.number().int().min(1).max(200).default(50) });

/** Body for POST /auth/forgot-password. */
export const forgotPasswordBody = z.object({ email: z.string().trim().toLowerCase().email('Enter a valid email address').max(254) });

/** Body for POST /auth/reset-password: the emailed token and a new password that meets the password rule. */
export const resetPasswordBody = z.object({ token: z.string().trim().min(10).max(200), password: passwordSchema });

/** Body for POST /auth/verify-email. */
export const verifyEmailBody = z.object({ token: z.string().trim().min(10).max(200) });
