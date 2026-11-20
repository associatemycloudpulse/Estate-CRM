// Which in-app notification groups a person has switched off. No row means "everything on". Only the groups the
// person turned off are stored, so a group added later is on for everyone by default.
import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

const notificationPreferenceSchema = new mongoose.Schema(
  {
    companyId: { type: ObjectId, ref: 'Company', required: true },
    userId: { type: ObjectId, ref: 'User', required: true },
    disabledGroups: { type: [String], default: [] },
  },
  { timestamps: true },
);

notificationPreferenceSchema.index({ companyId: 1, userId: 1 }, { unique: true });

export const NotificationPreference = mongoose.model('NotificationPreference', notificationPreferenceSchema);
