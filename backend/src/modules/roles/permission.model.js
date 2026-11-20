import mongoose from 'mongoose';

/**
 * The permission catalogue as stored data: one row per key in constants/permissions.js, rebuilt at every start
 * (see syncPermissions). The constants stay the source of truth; this collection lets reports, support and
 * future tooling see exactly which permissions exist and how they are grouped, without reading code.
 * Roles keep their own list of keys, so a role never depends on this collection to be checked.
 */
const permissionSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true, trim: true }, // "lead:archive"
    resource: { type: String, required: true, index: true }, // "lead"
    action: { type: String, required: true }, // "archive"
    group: { type: String, required: true }, // id of the group in the roles editor, e.g. "leads"
    groupLabel: { type: String, required: true },
  },
  { timestamps: true },
);

export const Permission = mongoose.model('Permission', permissionSchema);
