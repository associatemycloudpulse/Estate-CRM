import mongoose from 'mongoose';
import { PERMISSIONS_VERSION } from '../../constants/permissions.js';

const roleSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    name: { type: String, required: true, trim: true },
    key: { type: String, required: true, trim: true },
    isSystem: { type: Boolean, default: false },
    permissions: { type: [String], default: [] },
    // Which catalogue version this role's permissions were last brought up to (see PERMISSIONS_VERSION).
    permissionsVersion: { type: Number, default: PERMISSIONS_VERSION },
    dataScope: {
      type: String,
      enum: ['own', 'team', 'branch', 'company'],
      default: 'company',
    },
    restrictedFields: { type: [String], default: [] },
  },
  { timestamps: true },
);

roleSchema.index({ companyId: 1, key: 1 }, { unique: true });
roleSchema.index({ companyId: 1, name: 1 }, { unique: true });

export const Role = mongoose.model('Role', roleSchema);
