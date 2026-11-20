import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

export const BOOKING_STATUSES = ['reserved', 'confirmed', 'cancelled', 'expired'];
export const DEAL_STAGES = [
  'token_received',
  'agreement_pending',
  'agreement_signed',
  'registration_pending',
  'registered',
  'closed',
];
export const PAYMENT_STATUSES = ['pending', 'partial', 'paid', 'overdue', 'refunded'];
export const VERIFICATION_STATUSES = ['pending', 'submitted', 'verified', 'rejected'];
export const ACTIVE_STATUSES = ['reserved', 'confirmed'];

const bookingSchema = new mongoose.Schema(
  {
    companyId: { type: ObjectId, ref: 'Company', required: true },
    bookingCode: { type: String, required: true },
    leadId: { type: ObjectId, ref: 'Lead', required: true },
    customerProfileId: { type: ObjectId, ref: 'CustomerProfile', required: true },
    projectId: { type: ObjectId, ref: 'Project' },
    propertyId: { type: ObjectId, ref: 'Property', required: true },
    propertySnapshot: {
      title: String,
      unitNumber: String,
      projectName: String,
      listPriceMinor: Number,
    },
    agentId: { type: ObjectId, ref: 'User', required: true },
    teamId: { type: ObjectId, ref: 'Team' },
    createdBy: { type: ObjectId, ref: 'User' },
    status: { type: String, enum: BOOKING_STATUSES, default: 'reserved', required: true },
    // True while the booking holds its unit. The unique partial index below turns this
    // into the database-level double-booking guard (partial indexes cannot express `status in (...)`).
    isActive: { type: Boolean, default: true },
    dealStage: { type: String, enum: DEAL_STAGES },
    bookingDate: { type: Date, required: true },
    dealClosedAt: Date,
    reservedUntil: Date,
    agreedPriceMinor: { type: Number, required: true, min: 1 },
    discount: {
      amountMinor: { type: Number, min: 0 },
      percent: Number,
      reason: { type: String, maxlength: 300 },
      requiresApproval: Boolean,
      approvedBy: { type: ObjectId, ref: 'User' },
      approvedAt: Date,
    },
    bookingAmountMinor: { type: Number, required: true, min: 0 },
    totals: {
      scheduledMinor: { type: Number, default: 0 },
      paidMinor: { type: Number, default: 0 },
      refundedMinor: { type: Number, default: 0 },
      outstandingMinor: { type: Number, default: 0 },
    },
    paymentStatus: { type: String, enum: PAYMENT_STATUSES, default: 'pending' },
    verification: {
      agreementStatus: { type: String, enum: VERIFICATION_STATUSES, default: 'pending' },
      documentsStatus: { type: String, enum: VERIFICATION_STATUSES, default: 'pending' },
      verifiedBy: { type: ObjectId, ref: 'User' },
      verifiedAt: Date,
      notes: { type: String, maxlength: 500 },
    },
    confirmation: { confirmedBy: { type: ObjectId, ref: 'User' }, confirmedAt: Date },
    cancellation: {
      requestedBy: { type: ObjectId, ref: 'User' },
      requestedAt: Date,
      reason: { type: String, maxlength: 300 },
      approvedBy: { type: ObjectId, ref: 'User' },
      approvedAt: Date,
      refundDueMinor: { type: Number, min: 0 },
      refundStatus: { type: String, enum: ['not_applicable', 'pending', 'processed'] },
      rejectedReason: { type: String, maxlength: 300 },
    },
    notes: { type: String, maxlength: 1000 },
  },
  { timestamps: true },
);

bookingSchema.index({ companyId: 1, bookingCode: 1 }, { unique: true });
// Only one active (reserved or confirmed) booking per unit: a second attempt fails inside MongoDB itself.
bookingSchema.index(
  { companyId: 1, propertyId: 1 },
  { unique: true, partialFilterExpression: { isActive: true }, name: 'one_active_booking_per_property' },
);
bookingSchema.index({ companyId: 1, status: 1, bookingDate: -1 });
bookingSchema.index({ companyId: 1, status: 1, 'confirmation.confirmedAt': -1 }); // dashboard: booked value in a period
bookingSchema.index({ companyId: 1, leadId: 1 });
bookingSchema.index({ companyId: 1, customerProfileId: 1 });
bookingSchema.index({ companyId: 1, agentId: 1, status: 1 });
bookingSchema.index({ companyId: 1, teamId: 1, status: 1 }); // data scope: team
bookingSchema.index({ companyId: 1, projectId: 1, status: 1, 'confirmation.confirmedAt': -1 }); // reports: bookings per project
bookingSchema.index({ leadId: 1, status: 1 }); // reports: did this lead book
bookingSchema.index({ companyId: 1, status: 1, reservedUntil: 1 });
bookingSchema.index({ companyId: 1, paymentStatus: 1 });

export const Booking = mongoose.model('Booking', bookingSchema);
