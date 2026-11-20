import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

/**
 * An office of the company. A branch only groups teams (Team.branchId); agents and leads reach it through their team,
 * so no branch name is copied anywhere else.
 */
const branchSchema = new mongoose.Schema(
  {
    companyId: { type: ObjectId, ref: 'Company', required: true },
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 80 },
    code: { type: String, trim: true, uppercase: true, maxlength: 12 },
    city: { type: String, required: true, trim: true, maxlength: 80 },
    address: { type: String, trim: true, maxlength: 200 },
    phone: { type: String, trim: true, maxlength: 30 },
    managerId: { type: ObjectId, ref: 'User' },
    status: { type: String, enum: ['active', 'inactive'], default: 'active' },
  },
  { timestamps: true },
);

branchSchema.index({ companyId: 1, name: 1 }, { unique: true });
branchSchema.index({ companyId: 1, code: 1 }, { unique: true, partialFilterExpression: { code: { $type: 'string' } } });

export const Branch = mongoose.model('Branch', branchSchema);
