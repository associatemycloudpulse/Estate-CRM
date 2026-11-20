// HTTP layer for bookings. All rules (double-booking guard, two-person approvals, Won/Cancelled lead outcomes) live in bookings.service.js.
import { asyncHandler } from '../../utils/asyncHandler.js';
import * as payments from '../payments/payments.service.js';
import * as bookings from './bookings.service.js';

export const list = asyncHandler(async (req, res) => {
  res.json(await bookings.listBookings({ req, query: req.validated.query }));
});

export const summary = asyncHandler(async (req, res) => {
  res.json({ data: await bookings.bookingSummary({ req }) });
});

export const get = asyncHandler(async (req, res) => {
  res.json({ data: await bookings.getBooking({ req, id: req.params.id }) });
});

export const create = asyncHandler(async (req, res) => {
  res.status(201).json({ data: await bookings.createBooking({ req, body: req.body }) });
});

export const update = asyncHandler(async (req, res) => {
  res.json({ data: await bookings.updateBooking({ req, id: req.params.id, body: req.body }) });
});

export const history = asyncHandler(async (req, res) => {
  res.json({ data: await bookings.bookingHistory({ req, id: req.params.id }) });
});

export const approveDiscount = asyncHandler(async (req, res) => {
  res.json({ data: await bookings.approveDiscount({ req, id: req.params.id }) });
});

export const extend = asyncHandler(async (req, res) => {
  res.json({ data: await bookings.extendReservation({ req, id: req.params.id, hours: req.body.hours }) });
});

export const confirm = asyncHandler(async (req, res) => {
  res.json({ data: await bookings.confirmBooking({ req, id: req.params.id }) });
});

export const cancel = asyncHandler(async (req, res) => {
  res.json({ data: await bookings.cancelReserved({ req, id: req.params.id, body: req.body }) });
});

export const requestCancellation = asyncHandler(async (req, res) => {
  res.json({ data: await bookings.requestCancellation({ req, id: req.params.id, body: req.body }) });
});

export const approveCancellation = asyncHandler(async (req, res) => {
  res.json({ data: await bookings.approveCancellation({ req, id: req.params.id }) });
});

export const rejectCancellation = asyncHandler(async (req, res) => {
  res.json({ data: await bookings.rejectCancellation({ req, id: req.params.id, body: req.body }) });
});

export const verification = asyncHandler(async (req, res) => {
  res.json({ data: await bookings.updateVerification({ req, id: req.params.id, body: req.body }) });
});

export const dealStage = asyncHandler(async (req, res) => {
  res.json({ data: await bookings.advanceDealStage({ req, id: req.params.id, body: req.body }) });
});

export const listPayments = asyncHandler(async (req, res) => {
  res.json({ data: await payments.listForBooking({ req, bookingId: req.params.id }) });
});

export const addPayment = asyncHandler(async (req, res) => {
  res.status(201).json({ data: await payments.createInstalment({ req, bookingId: req.params.id, body: req.body }) });
});
