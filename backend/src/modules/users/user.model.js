import mongoose from 'mongoose';

const userSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, trim: true, lowercase: true },
    phone: String,
    phoneNormalized: String,
    passwordHash: { type: String, required: true, select: false },
    roleId: { type: mongoose.Schema.Types.ObjectId, ref: 'Role', required: true },
    teamId: { type: mongoose.Schema.Types.ObjectId, ref: 'Team' },
    status: {
      type: String,
      enum: ['invited', 'active', 'inactive'],
      default: 'active',
    },
    // Inputs for automatic lead assignment.
    assignment: {
      available: { type: Boolean, default: true },
      maxOpenLeads: { type: Number, default: null, min: 0, max: 10000 },
      lastAssignedAt: Date,
    },
    // Agent profile: where they work, what they cover and speak. Empty lists mean "no restriction" for assignment rules.
    profile: {
      branch: { type: String, trim: true, maxlength: 80 },
      territories: { type: [String], default: undefined }, // cities / localities the agent covers
      projectIds: { type: [mongoose.Schema.Types.ObjectId], ref: 'Project', default: undefined }, // projects the agent specialises in
      skills: { type: [String], default: undefined },
      languages: { type: [String], default: undefined },
    },
    // Set by the Super Admin to narrow what this person may do (see modules/super-admin/effective-access.js).
    restrictions: {
      deniedPermissions: { type: [String], default: undefined },
      readOnly: { type: Boolean, default: false },
      reason: { type: String, maxlength: 300 },
      restrictedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      restrictedAt: Date,
    },
    // Profile photo (see modules/auth/avatar.service.js). Only the storage key and a version live here.
    avatar: {
      storageKey: { type: String, select: true },
      mimeType: String,
      size: Number,
      updatedAt: Date,
    },
    emailVerifiedAt: Date,
    passwordChangedAt: Date,
    lastLoginAt: Date,
    failedLoginCount: { type: Number, default: 0 },
    lockedUntil: Date,
    passwordReset: {
      tokenHash: { type: String, select: false },
      expiresAt: { type: Date, select: false },
      requestedAt: { type: Date, select: false }, // when the last email was sent: limits how often one can be requested
    },
    emailVerification: {
      tokenHash: { type: String, select: false },
      expiresAt: { type: Date, select: false },
      requestedAt: { type: Date, select: false }, // when the last email was sent: limits how often one can be requested
    },
  },
  { timestamps: true },
);

userSchema.index({ companyId: 1, email: 1 }, { unique: true });
userSchema.index({ companyId: 1, teamId: 1, status: 1 });

userSchema.methods.toSafeJSON = function toSafeJSON() {
  return {
    id: this._id.toString(),
    companyId: this.companyId?.toString?.() ?? this.companyId,
    name: this.name,
    email: this.email,
    phone: this.phone,
    status: this.status,
    roleId: this.roleId?._id?.toString?.() ?? this.roleId?.toString?.() ?? this.roleId,
    roleKey: this.roleId?.key,
    emailVerifiedAt: this.emailVerifiedAt,
    lastLoginAt: this.lastLoginAt,
    // null when there is no photo; otherwise changes with every new photo, so screens know when to fetch it again.
    avatarVersion: this.avatar?.storageKey && this.avatar.updatedAt ? this.avatar.updatedAt.getTime() : null,
  };
};

export const User = mongoose.model('User', userSchema);
