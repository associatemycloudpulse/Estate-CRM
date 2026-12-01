// A scheduled property visit for a lead. Status flow: scheduled/confirmed -> completed | cancelled | no_show.
// Completed, cancelled and no_show are terminal: a new attempt is a new visit linked to the same lead.
import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

export const VISIT_STATUSES = ['scheduled', 'confirmed', 'completed', 'cancelled', 'no_show'];
export const INTEREST_LEVELS = ['high', 'medium', 'low', 'none'];
export const VISIT_PURPOSES = ['first_visit', 'revisit', 'family_visit', 'negotiation', 'handover', 'other'];
export const VISIT_EVENTS = ['scheduled', 'confirmed', 'rescheduled', 'edited', 'reassigned', 'completed', 'feedback_updated', 'cancelled', 'no_show'];

const siteVisitSchema = new mongoose.Schema(
  {
    companyId: { type: ObjectId, ref: 'Company', required: true },
    visitCode: { type: String, required: true },
    leadId: { type: ObjectId, ref: 'Lead', required: true },
    projectId: { type: ObjectId, ref: 'Project' },
    propertyId: { type: ObjectId, ref: 'Property' },
    agentId: { type: ObjectId, ref: 'User', required: true },
    teamId: { type: ObjectId, ref: 'Team' },
    scheduledAt: { type: Date, required: true },
    durationMinutes: { type: Number, default: 60, min: 15, max: 720 },
    meetingPoint: { type: String, trim: true, maxlength: 200 },
    status: { type: String, enum: VISIT_STATUSES, default: 'scheduled', required: true },
    confirmedAt: Date,
    completedAt: Date, // when it was marked completed
    visitedAt: Date, // when the customer actually came, if the visit happened before its scheduled time
    // Set by the reminder job once the agent has been told about this visit. Cleared on reschedule so the new time gets its own reminder.
    reminderSentAt: Date,
    cancelReason: { type: String, maxlength: 300 },
    rescheduleHistory: {
      type: [
        new mongoose.Schema(
          {
            from: Date,
            to: Date,
            reason: { type: String, maxlength: 300 },
            by: { type: ObjectId, ref: 'User' },
            at: { type: Date, default: Date.now },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    outcome: {
      attendees: { type: Number, min: 0, max: 100 },
      feedback: { type: String, maxlength: 1000 },
      objections: { type: String, maxlength: 1000 },
      interestLevel: { type: String, enum: INTEREST_LEVELS },
      nextStep: { type: String, maxlength: 500 },
    },
    purpose: { type: String, enum: VISIT_PURPOSES, default: 'first_visit' },
    notes: { type: String, maxlength: 1000 },
    // Who will actually come, when that is not the lead (a spouse, a parent). Falls back to the lead's own details.
    contactName: { type: String, trim: true, maxlength: 120 },
    contactPhone: { type: String, trim: true, maxlength: 20 },
    // Every change to this visit, oldest first. Kept after completion or cancellation so the story is never lost.
    history: {
      type: [
        new mongoose.Schema(
          {
            kind: { type: String, enum: VISIT_EVENTS, required: true },
            at: { type: Date, default: Date.now },
            by: { type: ObjectId, ref: 'User' },
            byName: String,
            detail: { type: String, maxlength: 400 },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    requestedVia: { type: String, enum: ['agent', 'website', 'portal'], default: 'agent' },
    createdBy: { type: ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

siteVisitSchema.index({ companyId: 1, visitCode: 1 }, { unique: true });
siteVisitSchema.index({ companyId: 1, agentId: 1, scheduledAt: 1 });
siteVisitSchema.index({ companyId: 1, teamId: 1, scheduledAt: 1 }); // data scope: team
siteVisitSchema.index({ companyId: 1, leadId: 1, scheduledAt: -1 });
siteVisitSchema.index({ companyId: 1, status: 1, scheduledAt: 1 });
siteVisitSchema.index({ companyId: 1, projectId: 1, scheduledAt: 1 });

export const SiteVisit = mongoose.model('SiteVisit', siteVisitSchema);
