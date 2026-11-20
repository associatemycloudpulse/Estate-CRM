import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

/** The buyer record behind a booking. Created from the lead the first time that lead books a unit. */
const customerProfileSchema = new mongoose.Schema(
  {
    companyId: { type: ObjectId, ref: 'Company', required: true },
    name: { type: String, required: true, trim: true },
    phone: { type: String, required: true },
    phoneNormalized: { type: String, required: true },
    email: { type: String, lowercase: true, trim: true },
    leadIds: { type: [ObjectId], default: [] },
    ownerId: { type: ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

customerProfileSchema.index({ companyId: 1, phoneNormalized: 1 });
customerProfileSchema.index({ companyId: 1, leadIds: 1 });

export const CustomerProfile = mongoose.model('CustomerProfile', customerProfileSchema);
