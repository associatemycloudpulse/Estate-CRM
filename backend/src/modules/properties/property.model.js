import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

export const PROPERTY_TYPES = ['apartment', 'villa', 'plot', 'commercial', 'office', 'shop', 'other'];
export const PROPERTY_STATUSES = ['available', 'reserved', 'booked', 'sold', 'unavailable'];
export const LISTING_PURPOSES = ['sale', 'rent'];
export const FACINGS = ['north', 'south', 'east', 'west', 'north_east', 'north_west', 'south_east', 'south_west'];
const HELD = ['reserved', 'booked', 'sold'];

const priceHistorySchema = new mongoose.Schema(
  {
    priceMinor: { type: Number, required: true, min: 1 },
    changedBy: { type: ObjectId, ref: 'User' },
    changedAt: { type: Date, default: Date.now },
    reason: { type: String, maxlength: 200 },
  },
  { _id: false },
);

const propertySchema = new mongoose.Schema(
  {
    companyId: { type: ObjectId, ref: 'Company', required: true },
    projectId: { type: ObjectId, ref: 'Project' },
    unitNumber: { type: String, trim: true, maxlength: 40 },
    // `<projectId>:<unit>` while the unit is live; unset when archived or standalone. Backs the unique index below
    // (partial indexes cannot test for a missing field, so uniqueness is expressed through this key).
    unitKey: { type: String },
    title: { type: String, required: true, trim: true, minlength: 2, maxlength: 160 },
    slug: { type: String, required: true, lowercase: true, trim: true },
    type: { type: String, enum: PROPERTY_TYPES, required: true },
    typeOther: { type: String, trim: true, maxlength: 60 }, // what "other" means here (e.g. Penthouse); only kept while type is "other"
    listingPurpose: { type: String, enum: LISTING_PURPOSES, default: 'sale' },
    description: { type: String, maxlength: 20000 },
    configuration: { type: String, trim: true, maxlength: 40 },
    bedrooms: { type: Number, min: 0, max: 50 },
    bathrooms: { type: Number, min: 0, max: 50 },
    floor: { type: Number, min: 0, max: 200 },
    totalFloors: { type: Number, min: 0, max: 200 },
    facing: { type: String, enum: FACINGS },
    area: {
      carpetSqFt: { type: Number, min: 1 },
      builtUpSqFt: { type: Number, min: 1 },
      superBuiltUpSqFt: { type: Number, min: 1 },
      plotSqFt: { type: Number, min: 1 },
    },
    priceMinor: { type: Number, required: true, min: 1 },
    priceHistory: { type: [priceHistorySchema], default: [] },
    amenities: { type: [String], default: undefined },
    address: {
      line1: String,
      locality: String,
      city: String,
      state: String,
      pincode: String,
    },
    status: { type: String, enum: PROPERTY_STATUSES, default: 'available', required: true },
    activeBookingId: { type: ObjectId, ref: 'Booking' },
    statusChangedAt: { type: Date, default: Date.now },
    isPublished: { type: Boolean, default: false },
    archivedAt: Date,
    createdBy: { type: ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

// A unit held by a booking must point at it; a free unit must not.
propertySchema.pre('validate', function checkBookingLink(next) {
  if (HELD.includes(this.status) && !this.activeBookingId) {
    return next(new Error(`A ${this.status} property needs an active booking`));
  }
  if (!HELD.includes(this.status) && this.activeBookingId) {
    return next(new Error(`A ${this.status} property cannot have an active booking`));
  }
  if (this.projectId && !this.unitNumber) return next(new Error('Units inside a project need a unit number'));
  this.unitKey = this.projectId && this.unitNumber && !this.archivedAt ? `${this.projectId}:${this.unitNumber.toLowerCase()}` : undefined;
  return next();
});

propertySchema.index({ companyId: 1, slug: 1 }, { unique: true });
propertySchema.index({ companyId: 1, unitKey: 1 }, { unique: true, partialFilterExpression: { unitKey: { $type: 'string' } } });
propertySchema.index({ companyId: 1, status: 1, type: 1, priceMinor: 1 });
propertySchema.index({ companyId: 1, projectId: 1, status: 1 });
propertySchema.index({ companyId: 1, configuration: 1 });
propertySchema.index({ companyId: 1, isPublished: 1, status: 1 });

export const Property = mongoose.model('Property', propertySchema);
