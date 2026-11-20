// A photo attached to a project or a property. The file itself lives in helpers/storage.service.js;
// this record keeps the metadata, the gallery order and which photo is the cover.
import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

export const MEDIA_OWNERS = ['project', 'property', 'booking', 'customer', 'site_visit', 'payment', 'company'];
// `photo` is the gallery. `brochure` and `floor_plan` are project documents (PDF or image) kept apart from the gallery.
// booking_document: general booking papers. id_proof and agreement are SENSITIVE: they need the file:view_sensitive permission.
// attachment: any ordinary file on a customer or site visit. receipt_proof: proof of a payment received. logo: the company logo.
export const MEDIA_KINDS = ['photo', 'brochure', 'floor_plan', 'booking_document', 'attachment', 'id_proof', 'agreement', 'receipt_proof', 'logo'];
export const SENSITIVE_KINDS = ['id_proof', 'agreement'];

const mediaSchema = new mongoose.Schema(
  {
    companyId: { type: ObjectId, ref: 'Company', required: true },
    ownerType: { type: String, enum: MEDIA_OWNERS, required: true },
    ownerId: { type: ObjectId, required: true },
    kind: { type: String, enum: MEDIA_KINDS, default: 'photo' },
    uploadedBy: { type: ObjectId, ref: 'User', required: true },
    originalName: { type: String, required: true, maxlength: 160 },
    caption: { type: String, trim: true, maxlength: 160 },
    mimeType: { type: String, required: true },
    size: { type: Number, required: true },
    storageKey: { type: String, required: true },
    sha256: { type: String, required: true },
    isCover: { type: Boolean, default: false },
    deletedAt: Date,
    deletedBy: { type: ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

mediaSchema.index({ companyId: 1, ownerType: 1, ownerId: 1, createdAt: 1 });
mediaSchema.index({ storageKey: 1 }, { unique: true });
// At most one cover per owner. Partial on isCover:true so ordinary photos are not indexed at all.
mediaSchema.index(
  { companyId: 1, ownerType: 1, ownerId: 1 },
  { unique: true, partialFilterExpression: { isCover: true }, name: 'one_cover_per_owner' },
);

export const Media = mongoose.model('Media', mediaSchema);
