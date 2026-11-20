import mongoose from 'mongoose';
import { SOURCE_CHANNELS } from '../../constants/lead.js';

const leadSourceSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true },
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 60 },
    key: { type: String, required: true, trim: true },
    channel: { type: String, enum: SOURCE_CHANNELS, required: true },
    isSystem: { type: Boolean, default: false },
    active: { type: Boolean, default: true },
  },
  { timestamps: true },
);

leadSourceSchema.index({ companyId: 1, key: 1 }, { unique: true });
leadSourceSchema.index({ companyId: 1, name: 1 }, { unique: true });

export const LeadSource = mongoose.model('LeadSource', leadSourceSchema);
