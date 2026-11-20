// Payment validation. Reference numbers are required for everything except cash (see payments.service.js).
import { z } from 'zod';
import { blankToUndefined, objectId } from '../../helpers/common.validator.js';
import { paginationQuerySchema } from '../../utils/pagination.js';
import { INSTALMENT_STATUSES, PAYMENT_MODES } from './payment.model.js';

const money = z.number().int('Enter a whole number of paise').min(1, 'Amount must be greater than zero');
const date = z.coerce.date({ message: 'Enter a valid date' });

export const instalmentBody = z.object({
  title: z.string().trim().min(2).max(80),
  amountMinor: money,
  dueDate: date,
});

export const updateInstalmentBody = instalmentBody
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');

export const transactionBody = z.object({
  kind: z.enum(['payment', 'refund']).default('payment'),
  amountMinor: money,
  paidAt: date,
  mode: z.enum(PAYMENT_MODES),
  referenceNo: blankToUndefined(z.string().trim().max(80).optional()),
  note: blankToUndefined(z.string().trim().max(300).optional()),
  // Sent by the admin once per dialog. A repeat of the same key (double-click, retry after a timeout) returns the
  // transaction already recorded instead of recording the money again.
  idempotencyKey: z.string().trim().min(8).max(80).optional(),
});

export const reasonBody = z.object({ reason: z.string().trim().min(2, 'Give a reason').max(300) });

export const transactionParams = z.object({ id: objectId, transactionId: objectId });

/** Payment and refund history: every money movement, newest first. */
export const listTransactionsQuery = paginationQuerySchema.extend({
  kind: z.enum(['payment', 'refund']).optional(),
  bookingId: objectId.optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});

export const listInstalmentsQuery = paginationQuerySchema.extend({
  status: z.enum([...INSTALMENT_STATUSES]).optional(),
  bookingId: objectId.optional(),
  agentId: objectId.optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});
