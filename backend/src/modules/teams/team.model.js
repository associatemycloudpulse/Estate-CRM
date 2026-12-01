import mongoose from 'mongoose';

const teamSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 80 },
    description: { type: String, trim: true, maxlength: 300 },
    managerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    status: { type: String, enum: ['active', 'inactive'], default: 'active' },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: 'Branch' },
    // Cities / localities and projects the team covers. An agent with no list of their own works inside these, so the
    // coverage is written once, here, and not copied onto every agent.
    territories: { type: [String], default: undefined },
    projectIds: { type: [mongoose.Schema.Types.ObjectId], default: undefined },
  },
  { timestamps: true },
);

teamSchema.index({ companyId: 1, name: 1 }, { unique: true });
teamSchema.index({ companyId: 1, status: 1 });
teamSchema.index({ companyId: 1, managerId: 1, status: 1 }); // "which teams do I lead?", asked at sign-in and on team requests

export const Team = mongoose.model('Team', teamSchema);
