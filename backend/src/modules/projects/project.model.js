// A development (e.g. "Green Valley") that groups units. Unit counts are NOT stored here: they are computed from
// the inventory on read, so they can never drift out of date.
import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

export const PROJECT_STATUSES = ['upcoming', 'under_construction', 'ready_to_move', 'completed'];
export const PROJECT_TYPES = ['residential', 'commercial', 'mixed_use', 'plotted'];

const projectSchema = new mongoose.Schema(
  {
    companyId: { type: ObjectId, ref: 'Company', required: true },
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 120 },
    slug: { type: String, required: true, lowercase: true, trim: true },
    description: { type: String, maxlength: 20000 },
    developerName: { type: String, trim: true, maxlength: 120 },
    rera: { number: { type: String, trim: true, maxlength: 60 }, validUntil: Date },
    address: {
      line1: { type: String, trim: true, maxlength: 200 },
      locality: { type: String, trim: true, maxlength: 80 },
      city: { type: String, required: true, trim: true, maxlength: 80 },
      state: { type: String, trim: true, maxlength: 80 },
      pincode: { type: String, trim: true, maxlength: 12 },
    },
    projectType: { type: String, enum: PROJECT_TYPES, default: 'residential' },
    managerId: { type: ObjectId, ref: 'User' }, // the project manager (a staff user)
    // Map pin. Both are set together or not at all (checked in the validator).
    coordinates: { lat: { type: Number, min: -90, max: 90 }, lng: { type: Number, min: -180, max: 180 } },
    lifecycleStatus: { type: String, enum: PROJECT_STATUSES, required: true, default: 'upcoming' },
    expectedCompletionDate: Date,
    amenities: { type: [String], default: undefined },
    isPublished: { type: Boolean, default: false },
    archivedAt: Date,
    createdBy: { type: ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

projectSchema.index({ companyId: 1, slug: 1 }, { unique: true });
projectSchema.index({ companyId: 1, lifecycleStatus: 1 });
projectSchema.index({ companyId: 1, managerId: 1 });
projectSchema.index({ companyId: 1, 'address.city': 1 });
projectSchema.index({ companyId: 1, isPublished: 1 });

export const Project = mongoose.model('Project', projectSchema);
