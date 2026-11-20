// Two append-only records kept beside a property:
//  - PropertyPriceHistory: every list-price change (including the first price), with who, why and when.
//  - PropertyStatusEvent:  every availability change, linked to the booking behind it where there is one.
// Nothing here is ever edited or deleted, so the full story of a unit can always be reconstructed.
import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

const priceHistorySchema = new mongoose.Schema(
  {
    companyId: { type: ObjectId, ref: 'Company', required: true },
    propertyId: { type: ObjectId, ref: 'Property', required: true },
    projectId: { type: ObjectId, ref: 'Project' },
    kind: { type: String, enum: ['initial', 'change'], required: true },
    fromPriceMinor: { type: Number, min: 0 }, // empty for the initial price
    toPriceMinor: { type: Number, required: true, min: 1 },
    reason: { type: String, maxlength: 200 },
    changedBy: { type: ObjectId, ref: 'User' },
    changedByName: String,
  },
  { timestamps: { createdAt: 'changedAt', updatedAt: false } },
);
priceHistorySchema.index({ companyId: 1, propertyId: 1, changedAt: -1 });

export const STATUS_EVENT_KINDS = ['created', 'manual', 'reserved', 'booked', 'sold', 'released'];

const statusEventSchema = new mongoose.Schema(
  {
    companyId: { type: ObjectId, ref: 'Company', required: true },
    propertyId: { type: ObjectId, ref: 'Property', required: true },
    projectId: { type: ObjectId, ref: 'Project' },
    kind: { type: String, enum: STATUS_EVENT_KINDS, required: true },
    fromStatus: String,
    toStatus: { type: String, required: true },
    bookingId: { type: ObjectId, ref: 'Booking' }, // the booking that caused the change, if any
    reason: { type: String, maxlength: 200 },
    actorId: { type: ObjectId, ref: 'User' },
    actorName: String,
  },
  { timestamps: { createdAt: 'occurredAt', updatedAt: false } },
);
statusEventSchema.index({ companyId: 1, propertyId: 1, occurredAt: -1 });
statusEventSchema.index({ companyId: 1, bookingId: 1 }, { sparse: true });

export const PropertyPriceHistory = mongoose.model('PropertyPriceHistory', priceHistorySchema);
export const PropertyStatusEvent = mongoose.model('PropertyStatusEvent', statusEventSchema);
