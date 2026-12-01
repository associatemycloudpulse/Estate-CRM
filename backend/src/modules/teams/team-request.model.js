import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

export const TEAM_REQUEST_STATUSES = ['pending', 'approved', 'rejected'];

// A team leader's request for a new team. Nothing is a team until an Admin approves it; the team then gets the
// request's own id, so one request can never produce two teams.
const teamRequestSchema = new mongoose.Schema(
  {
    companyId: { type: ObjectId, ref: 'Company', required: true },
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 80 },
    description: { type: String, trim: true, maxlength: 300 },
    requestedBy: { type: ObjectId, ref: 'User', required: true },
    status: { type: String, enum: TEAM_REQUEST_STATUSES, default: 'pending' },
    decidedBy: { type: ObjectId, ref: 'User' },
    decidedAt: Date,
    decisionNote: { type: String, trim: true, maxlength: 300 },
    teamId: { type: ObjectId, ref: 'Team' }, // set once the approved team exists
  },
  { timestamps: true },
);

teamRequestSchema.index({ companyId: 1, status: 1, createdAt: -1 }); // the Admin's queue
teamRequestSchema.index({ companyId: 1, requestedBy: 1, createdAt: -1 }); // "my requests"
// Only one open request per team name.
teamRequestSchema.index({ companyId: 1, name: 1 }, { unique: true, partialFilterExpression: { status: 'pending' } });

export const TeamRequest = mongoose.model('TeamRequest', teamRequestSchema);
