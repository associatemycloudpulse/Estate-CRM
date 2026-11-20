import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

export const INSTALMENT_STATUSES = ['pending', 'partial', 'paid', 'overdue', 'refunded'];
export const PAYMENT_MODES = ['upi', 'bank_transfer', 'cheque', 'card', 'cash', 'gateway'];

const transactionSchema = new mongoose.Schema({
  kind: { type: String, enum: ['payment', 'refund'], required: true },
  amountMinor: { type: Number, required: true, min: 1 },
  paidAt: { type: Date, required: true },
  mode: { type: String, enum: PAYMENT_MODES, required: true },
  referenceNo: { type: String, trim: true, maxlength: 80 },
  receiptNo: { type: String },
  note: { type: String, maxlength: 300 },
  recordedBy: { type: ObjectId, ref: 'User' },
  recordedAt: { type: Date, default: Date.now },
  idempotencyKey: { type: String, maxlength: 80 },
  voided: { type: Boolean, default: false },
  voidedBy: { type: ObjectId, ref: 'User' },
  voidedAt: Date,
  voidReason: { type: String, maxlength: 300 },
});

/** One instalment line of a booking; money received is an append-only list of transactions. */
const paymentSchema = new mongoose.Schema(
  {
    companyId: { type: ObjectId, ref: 'Company', required: true },
    bookingId: { type: ObjectId, ref: 'Booking', required: true },
    leadId: { type: ObjectId, ref: 'Lead' },
    customerProfileId: { type: ObjectId, ref: 'CustomerProfile' },
    agentId: { type: ObjectId, ref: 'User' },
    teamId: { type: ObjectId, ref: 'Team' },
    sequence: { type: Number, required: true },
    title: { type: String, required: true, trim: true, maxlength: 80 },
    amountMinor: { type: Number, required: true, min: 1 },
    dueDate: { type: Date, required: true },
    paidMinor: { type: Number, default: 0 },
    refundedMinor: { type: Number, default: 0 },
    status: { type: String, enum: INSTALMENT_STATUSES, default: 'pending', required: true },
    transactions: { type: [transactionSchema], default: [] },
    waived: { by: { type: ObjectId, ref: 'User' }, at: Date, reason: { type: String, maxlength: 300 } },
  },
  { timestamps: true },
);

paymentSchema.index({ companyId: 1, bookingId: 1, sequence: 1 }, { unique: true });
paymentSchema.index({ companyId: 1, status: 1, dueDate: 1 });
paymentSchema.index({ companyId: 1, customerProfileId: 1, dueDate: 1 });
paymentSchema.index({ companyId: 1, agentId: 1, status: 1 });
paymentSchema.index({ companyId: 1, teamId: 1, status: 1 }); // data scope: team
paymentSchema.index({ companyId: 1, 'transactions.paidAt': 1 }); // reports: collections in a period
// Receipt numbers are unique per company. Partial (not sparse): a sparse compound index would still index
// every instalment that has no transactions yet as (companyId, null) and reject the second one.
paymentSchema.index(
  { companyId: 1, 'transactions.receiptNo': 1 },
  { unique: true, partialFilterExpression: { 'transactions.receiptNo': { $type: 'string' } } },
);

// One submission, one transaction: the same key can never be stored twice in a company.
paymentSchema.index(
  { companyId: 1, 'transactions.idempotencyKey': 1 },
  { unique: true, partialFilterExpression: { 'transactions.idempotencyKey': { $type: 'string' } } },
);

export const Payment = mongoose.model('Payment', paymentSchema);
