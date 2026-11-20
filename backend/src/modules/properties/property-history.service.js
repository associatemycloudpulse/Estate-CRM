import { Booking } from '../bookings/booking.model.js';
import { PropertyPriceHistory, PropertyStatusEvent } from './property-history.model.js';
import { Property } from './property.model.js';
import { AppError } from '../../utils/AppError.js';

/** Writes a price record. Never throws into the caller's flow: the property itself already holds the current price. */
export async function recordPrice({ property, kind, fromPriceMinor, toPriceMinor, reason, actor }) {
  await PropertyPriceHistory.create({
    companyId: property.companyId,
    propertyId: property._id,
    projectId: property.projectId,
    kind,
    fromPriceMinor,
    toPriceMinor,
    reason,
    changedBy: actor?._id,
    changedByName: actor?.name,
  });
}

/** Writes an availability event. `actor` is the signed-in user, or omitted for system changes (expiry job). */
export async function recordStatusEvent({ companyId, propertyId, projectId, kind, fromStatus, toStatus, bookingId, reason, actor }) {
  await PropertyStatusEvent.create({
    companyId,
    propertyId,
    projectId,
    kind,
    fromStatus,
    toStatus,
    bookingId,
    reason,
    actorId: actor?._id,
    actorName: actor?.name ?? (actor ? undefined : 'System'),
  });
}

async function loadProperty(req, id) {
  const property = await Property.findOne({ _id: id, companyId: req.companyId }).select('_id');
  if (!property) throw new AppError('Property not found', { status: 404, code: 'NOT_FOUND' });
  return property;
}

/**
 * Units created before the PropertyPriceHistory collection existed only carry the price list inside the property itself.
 * The first time such a unit's history is read, that list is copied across (once, in order), so nothing is lost and
 * the collection becomes the single source from then on.
 */
async function backfillFromEmbedded(req, propertyId) {
  if (await PropertyPriceHistory.exists({ companyId: req.companyId, propertyId })) return;
  const property = await Property.findOne({ _id: propertyId, companyId: req.companyId }).select('projectId priceHistory').populate({ path: 'priceHistory.changedBy', select: 'name' });
  const embedded = [...(property?.priceHistory ?? [])].sort((x, y) => new Date(x.changedAt) - new Date(y.changedAt));
  if (!embedded.length) return;
  let previous;
  const docs = embedded.map((h, i) => {
    const doc = {
      companyId: req.companyId,
      propertyId,
      projectId: property.projectId,
      kind: i === 0 ? 'initial' : 'change',
      fromPriceMinor: i === 0 ? undefined : previous,
      toPriceMinor: h.priceMinor,
      reason: h.reason,
      changedBy: h.changedBy?._id,
      changedByName: h.changedBy?.name,
      changedAt: h.changedAt,
    };
    previous = h.priceMinor;
    return doc;
  });
  await PropertyPriceHistory.insertMany(docs);
}

export async function listPriceHistory({ req, id }) {
  const property = await loadProperty(req, id);
  await backfillFromEmbedded(req, property._id);
  const rows = await PropertyPriceHistory.find({ companyId: req.companyId, propertyId: property._id }).sort({ changedAt: -1 });
  return rows.map((r) => ({
    id: r._id.toString(),
    kind: r.kind,
    fromPriceMinor: r.fromPriceMinor ?? null,
    toPriceMinor: r.toPriceMinor,
    reason: r.reason ?? null,
    changedByName: r.changedByName ?? null,
    changedAt: r.changedAt,
  }));
}

export async function listStatusHistory({ req, id }) {
  const property = await loadProperty(req, id);
  const rows = await PropertyStatusEvent.find({ companyId: req.companyId, propertyId: property._id }).sort({ occurredAt: -1 }).limit(200);
  const bookings = await Booking.find({ _id: { $in: rows.map((r) => r.bookingId).filter(Boolean) } }).select('bookingCode');
  const codes = new Map(bookings.map((b) => [b._id.toString(), b.bookingCode]));
  return rows.map((r) => ({
    id: r._id.toString(),
    kind: r.kind,
    fromStatus: r.fromStatus ?? null,
    toStatus: r.toStatus,
    bookingId: r.bookingId?.toString() ?? null,
    bookingCode: r.bookingId ? (codes.get(r.bookingId.toString()) ?? null) : null,
    reason: r.reason ?? null,
    actorName: r.actorName ?? null,
    occurredAt: r.occurredAt,
  }));
}
