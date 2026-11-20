// Booking validation. Amounts are integer paise. The service additionally checks business rules
// (booking amount <= agreed price, discount approval threshold) because they depend on stored data.
import { z } from 'zod';
import { blankToUndefined, objectId } from '../../helpers/common.validator.js';
import { paginationQuerySchema } from '../../utils/pagination.js';
import { BOOKING_STATUSES, DEAL_STAGES, PAYMENT_STATUSES, VERIFICATION_STATUSES } from './booking.model.js';

const money = z.number().int('Enter a whole number of paise').min(1);
const reason = (min = 2) => z.string().trim().min(min, 'Give a reason').max(300);

export const createBookingBody = z.object({
  leadId: objectId,
  propertyId: objectId,
  agentId: blankToUndefined(objectId.optional()),
  agreedPriceMinor: money.optional(),
  bookingAmountMinor: z.number().int().min(0).default(0),
  reservationHours: z.number().int().min(1).max(720).optional(),
  discountReason: blankToUndefined(z.string().trim().max(300).optional()),
  notes: blankToUndefined(z.string().trim().max(1000).optional()),
});

/** Edit a booking that is still open: its notes and its selling agent. Money and unit changes have their own flows. */
export const updateBookingBody = z
  .object({
    notes: z.string().trim().max(1000),
    agentId: objectId,
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');

export const cancelBody = z.object({ reason: reason() });

export const cancelRequestBody = z.object({
  reason: reason(),
  refundDueMinor: z.number().int().min(0).optional(),
});

export const rejectBody = z.object({ reason: reason() });

export const extendBody = z.object({ hours: z.number().int().min(1).max(720) });

export const dealStageBody = z.object({ dealStage: z.enum(DEAL_STAGES) });

export const verificationBody = z
  .object({
    agreementStatus: z.enum(VERIFICATION_STATUSES),
    documentsStatus: z.enum(VERIFICATION_STATUSES),
    notes: z.union([z.string().trim().max(500), z.null()]),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');

export const listBookingsQuery = paginationQuerySchema.extend({
  status: z.enum(BOOKING_STATUSES).optional(),
  paymentStatus: z.enum(PAYMENT_STATUSES).optional(),
  dealStage: z.enum(DEAL_STAGES).optional(),
  leadId: objectId.optional(),
  propertyId: objectId.optional(),
  projectId: objectId.optional(),
  agentId: objectId.optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  // true/any = both queues; discount / cancellation = one approval queue
  pendingApproval: z
    .union([z.literal('true'), z.literal('discount'), z.literal('cancellation'), z.literal(true)])
    .optional()
    .transform((v) => (v === true ? 'true' : v)),
});
