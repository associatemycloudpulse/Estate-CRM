import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

/**
 * What the company actually paid for advertising: one amount for one lead source (and optionally one campaign) over a
 * run of calendar days. The reports spread the amount evenly over those days, so any period gets its fair share.
 * Days are company-local calendar dates (YYYY-MM-DD), so a period boundary never splits a day by time zone.
 * Money is in minor units (paise), like every other amount in the CRM. Nothing here is ever estimated: an entry exists
 * only because a person recorded it.
 */
const adSpendSchema = new mongoose.Schema(
  {
    companyId: { type: ObjectId, ref: 'Company', required: true },
    sourceId: { type: ObjectId, ref: 'LeadSource', required: true },
    // Blank = spend on the source as a whole; a name = spend on that one campaign (the name leads are tagged with).
    campaign: { type: String, trim: true, maxlength: 120, default: '' },
    startDay: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    endDay: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    amountMinor: { type: Number, required: true, min: 1, validate: Number.isInteger },
    notes: { type: String, trim: true, maxlength: 500 },
    createdBy: { type: ObjectId, ref: 'User' },
    updatedBy: { type: ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

adSpendSchema.index({ companyId: 1, startDay: 1, endDay: 1 });
adSpendSchema.index({ companyId: 1, sourceId: 1, campaign: 1, startDay: 1 });

export const AdSpend = mongoose.model('AdSpend', adSpendSchema);
