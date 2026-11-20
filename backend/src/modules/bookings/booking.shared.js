import { AppError } from '../../utils/AppError.js';
import { Booking, ACTIVE_STATUSES } from './booking.model.js';

/** Bookings (and their instalments) the caller may see: company, then role data scope on the selling agent. */
export function bookingScopeFilter(req) {
  const filter = { companyId: req.companyId };
  if (req.dataScope === 'own') filter.agentId = req.user._id;
  else if (req.dataScope === 'team' || req.dataScope === 'branch') {
    filter.$or = req.user.teamId ? [{ agentId: req.user._id }, { teamId: req.user.teamId }] : [{ agentId: req.user._id }];
  }
  return filter;
}

export const bookingNotFound = () => new AppError('Booking not found', { status: 404, code: 'NOT_FOUND' });

export async function loadBooking(req, id) {
  const booking = await Booking.findOne({ _id: id, ...bookingScopeFilter(req) });
  if (!booking) throw bookingNotFound();
  return booking;
}

export function assertBookingActive(booking, what = 'change') {
  if (!ACTIVE_STATUSES.includes(booking.status)) {
    throw new AppError(`This booking is ${booking.status}, so it cannot ${what}.`, { status: 409, code: 'BOOKING_NOT_ACTIVE' });
  }
}
