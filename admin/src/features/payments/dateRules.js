import { toIsoDate } from '@/lib/utils/format';
import { useAuthStore } from '@/store/auth.store';

/*
 * Which past dates a payment plan accepts. These mirror the server (backend payments.service.js): only the Super Admin
 * may back-date, to enter old bookings and historical records. Dates are `YYYY-MM-DD`.
 */

export const useMayBackDate = () => useAuthStore((s) => s.user?.roleKey) === 'super_admin';

/** A due date starts today. A line being edited may also keep the past date it already has (`saved`). */
export function dueDateRule({ backDating, saved = '', today = toIsoDate(new Date()) }) {
  const min = backDating ? undefined : today;
  const alsoAllow = !backDating && saved && saved < today ? [saved] : [];
  const allows = (date) => !min || date >= min || alsoAllow.includes(date);
  return { min, alsoAllow, allows };
}

/** Money moves between the day the booking was made and today. */
export function paidDateRule({ backDating, bookingDate, today = toIsoDate(new Date()) }) {
  return { min: !backDating && bookingDate ? toIsoDate(new Date(bookingDate)) : undefined, max: today };
}
