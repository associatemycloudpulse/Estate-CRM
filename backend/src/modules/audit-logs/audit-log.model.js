import mongoose from 'mongoose';

const auditLogSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', index: true },
    actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    actorName: String,
    action: { type: String, required: true, trim: true }, // e.g. lead.create, auth.login
    entityType: { type: String, trim: true },
    entityId: { type: String, trim: true },
    summary: String,
    changes: {
      before: mongoose.Schema.Types.Mixed,
      after: mongoose.Schema.Types.Mixed,
    },
    meta: mongoose.Schema.Types.Mixed,
    requestId: String,
    ip: String,
    userAgent: String,
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

auditLogSchema.index({ companyId: 1, createdAt: -1 });
auditLogSchema.index({ companyId: 1, entityType: 1, entityId: 1, createdAt: -1 });
auditLogSchema.index({ companyId: 1, actorId: 1, createdAt: -1 });
auditLogSchema.index({ companyId: 1, action: 1, createdAt: -1 });

// Audit history is append-only: block updates and deletes.
const immutable = () => {
  throw new Error('Audit logs are immutable');
};
for (const op of [
  'updateOne',
  'updateMany',
  'findOneAndUpdate',
  'findOneAndReplace',
  'replaceOne',
  'deleteOne',
  'deleteMany',
  'findOneAndDelete',
  'bulkWrite',
]) {
  auditLogSchema.pre(op, immutable);
}
auditLogSchema.pre('deleteOne', { document: true, query: false }, immutable);
auditLogSchema.pre('save', function blockResave() {
  if (!this.isNew) throw new Error('Audit logs are immutable');
});

export const AuditLog = mongoose.model('AuditLog', auditLogSchema);
