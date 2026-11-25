import mongoose from 'mongoose';

const companySchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 120 },
    slug: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      match: /^[a-z0-9-]+$/,
    },
    legalName: String,
    contact: {
      email: String,
      phone: String,
      website: String,
    },
    address: {
      line1: { type: String, trim: true, maxlength: 160 },
      line2: { type: String, trim: true, maxlength: 160 },
      city: { type: String, trim: true, maxlength: 80 },
      state: { type: String, trim: true, maxlength: 80 },
      pincode: { type: String, trim: true, maxlength: 12 },
      country: { type: String, trim: true, maxlength: 80 },
    },
    // The logo is a private file in the media collection (owner 'company', kind 'logo'). Only the pointer lives here.
    logoMediaId: { type: mongoose.Schema.Types.ObjectId, ref: 'Media' },
    status: { type: String, enum: ['active', 'suspended'], default: 'active' },
    // Controls only the Super Admin can change (see modules/super-admin).
    controls: {
      disabledModules: { type: [String], default: undefined }, // permission group ids switched off for everyone but the Super Admin
      maxUsers: { type: Number, default: null, min: 1, max: 100000 }, // cap on active + invited staff accounts
      // Platform controls (Part 17): the company's Admin can read these but only the Super Admin can change them.
      auditRetentionDays: { type: Number, default: null, min: 90, max: 3650 }, // null = audit entries are kept forever
      maxFileMb: { type: Number, default: null, min: 1, max: 25 }, // largest single upload; null = the built-in limit of each file kind
      storageQuotaMb: { type: Number, default: null, min: 10, max: 10_000_000 }, // total file storage; null = no quota
      // Super Admin is a system-level role, not a sales desk: manual lead entry / import is off unless this emergency switch is on.
      superAdminLeadEntry: { type: Boolean, default: false },
      deletedFileRetentionDays: { type: Number, default: null, min: 1, max: 365 }, // how long a deleted file stays recoverable before it is erased; null = 30
    },
  },
  { timestamps: true },
);

export const Company = mongoose.model('Company', companySchema);
