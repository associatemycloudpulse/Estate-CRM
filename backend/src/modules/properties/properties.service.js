import mongoose from 'mongoose';
import { assertTypeOffered } from '../settings/crm-options.service.js';
import { Project } from '../projects/project.model.js';
import { Property } from './property.model.js';
import { AppError } from '../../utils/AppError.js';
import { buildSearchFilter, buildSort, escapeRegex, paginate } from '../../utils/pagination.js';
import { uniqueSlug } from '../../utils/slug.js';
import { writeAudit } from '../audit-logs/audit.service.js';
import { assertCan } from '../../helpers/permissions.helper.js';
import { recordPrice, recordStatusEvent } from './property-history.service.js';

const SORTABLE = ['title', 'unitNumber', 'priceMinor', 'createdAt', 'status', 'bedrooms'];
const HELD = ['reserved', 'booked', 'sold'];
const POPULATE = [{ path: 'projectId', select: 'name slug address.city projectType' }];

const notFound = () => new AppError('Property not found', { status: 404, code: 'NOT_FOUND' });
const invalid = (path, message) =>
  new AppError('Validation failed', { status: 422, code: 'VALIDATION_ERROR', details: [{ in: 'body', path, message }] });

export function serializeProperty(p, { withHistory = false } = {}) {
  const project = p.projectId && typeof p.projectId === 'object' && p.projectId.name ? p.projectId : null;
  return {
    id: p._id.toString(),
    projectId: (project?._id ?? p.projectId)?.toString() ?? null,
    projectName: project?.name ?? null,
    projectType: project?.projectType ?? null,
    unitNumber: p.unitNumber ?? null,
    title: p.title,
    slug: p.slug,
    type: p.type,
    typeOther: p.type === 'other' ? (p.typeOther ?? null) : null,
    listingPurpose: p.listingPurpose,
    configuration: p.configuration ?? null,
    description: p.description ?? null,
    bedrooms: p.bedrooms ?? null,
    bathrooms: p.bathrooms ?? null,
    floor: p.floor ?? null,
    totalFloors: p.totalFloors ?? null,
    facing: p.facing ?? null,
    area: {
      carpetSqFt: p.area?.carpetSqFt ?? null,
      builtUpSqFt: p.area?.builtUpSqFt ?? null,
      superBuiltUpSqFt: p.area?.superBuiltUpSqFt ?? null,
      plotSqFt: p.area?.plotSqFt ?? null,
    },
    priceMinor: p.priceMinor,
    amenities: p.amenities ?? [],
    address: {
      line1: p.address?.line1 ?? null,
      locality: p.address?.locality ?? null,
      city: p.address?.city ?? project?.address?.city ?? null,
      state: p.address?.state ?? null,
      pincode: p.address?.pincode ?? null,
    },
    status: p.status,
    activeBookingId: p.activeBookingId?.toString() ?? null,
    statusChangedAt: p.statusChangedAt,
    isPublished: p.isPublished,
    archivedAt: p.archivedAt ?? null,
    ...(withHistory
      ? {
          priceHistory: [...(p.priceHistory ?? [])]
            .sort((a, b) => b.changedAt - a.changedAt)
            .map((h) => ({
              priceMinor: h.priceMinor,
              changedAt: h.changedAt,
              reason: h.reason ?? null,
              changedByName: h.changedBy?.name ?? null,
            })),
        }
      : {}),
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  };
}

async function load(companyId, id, { populate = true, history = false } = {}) {
  let query = Property.findOne({ _id: id, companyId });
  if (populate) query = query.populate(POPULATE);
  if (history) query = query.populate({ path: 'priceHistory.changedBy', select: 'name' });
  const property = await query;
  if (!property) throw notFound();
  return property;
}

async function assertProject(companyId, projectId) {
  const project = await Project.findOne({ _id: projectId, companyId });
  if (!project) throw invalid('projectId', 'Unknown project');
  if (project.archivedAt) throw invalid('projectId', 'This project is archived');
  return project;
}

function duplicateUnit(error) {
  if (error.code === 11000) {
    return new AppError('This project already has a unit with that number', { status: 409, code: 'DUPLICATE_UNIT' });
  }
  return error;
}

/** The inventory search box. Spaces do not matter for the configuration: "3bhk" finds "3 BHK". */
function inventorySearch(term) {
  const filter = buildSearchFilter(term, ['title', 'unitNumber', 'configuration', 'typeOther']);
  const compact = String(term ?? '').replace(/\s+/g, '');
  if (filter.$or && compact) filter.$or.push({ configuration: new RegExp([...compact].map(escapeRegex).join('\\s*'), 'i') });
  return filter;
}

export async function listProperties({ req, query }) {
  const filter = {
    companyId: req.companyId,
    ...inventorySearch(query.search),
  };
  for (const key of ['projectId', 'status', 'type', 'listingPurpose', 'bedrooms', 'facing']) {
    if (query[key] !== undefined) filter[key] = query[key];
  }
  if (query.configuration) filter.configuration = new RegExp(`^${escapeRegex(query.configuration)}$`, 'i');
  if (query.standalone === true) filter.projectId = null;
  if (query.minPrice !== undefined || query.maxPrice !== undefined) {
    filter.priceMinor = {
      ...(query.minPrice !== undefined ? { $gte: query.minPrice } : {}),
      ...(query.maxPrice !== undefined ? { $lte: query.maxPrice } : {}),
    };
  }
  if (query.archived === 'exclude') filter.archivedAt = null;
  if (query.archived === 'only') filter.archivedAt = { $ne: null };

  const result = await paginate(Property, filter, {
    page: query.page,
    limit: query.limit,
    sort: buildSort(query.sort, SORTABLE, { createdAt: -1 }),
    populate: POPULATE,
    lean: false,
  });
  return { data: result.data.map((p) => serializeProperty(p)), meta: result.meta };
}

/** Inventory counts for the page header: total and per status, optionally for one project. */
const asObjectId = (id) => (id && mongoose.isValidObjectId(id) ? new mongoose.Types.ObjectId(id) : undefined);

export async function inventorySummary({ req, projectId }) {
  const pid = asObjectId(projectId);
  const match = { companyId: req.companyId, archivedAt: null, ...(pid ? { projectId: pid } : {}) };
  const rows = await Property.aggregate([
    { $match: match },
    { $group: { _id: '$status', n: { $sum: 1 }, value: { $sum: '$priceMinor' } } },
  ]);
  const byStatus = Object.fromEntries(['available', 'reserved', 'booked', 'sold', 'unavailable'].map((s) => [s, { count: 0, valueMinor: 0 }]));
  for (const r of rows) byStatus[r._id] = { count: r.n, valueMinor: r.value };
  return { total: rows.reduce((s, r) => s + r.n, 0), byStatus };
}

export async function getProperty({ req, id }) {
  return serializeProperty(await load(req.companyId, id, { history: true }), { withHistory: true });
}

export async function createProperty({ req, body }) {
  await assertTypeOffered({ companyId: req.companyId, kind: 'property-types', key: body.type });
  const project = body.projectId ? await assertProject(req.companyId, body.projectId) : null;
  const now = new Date();
  let property;
  try {
    property = await Property.create({
      ...body,
      typeOther: body.type === 'other' ? body.typeOther : undefined, // a name for "other" only means something while the type is other
      companyId: req.companyId,
      slug: await uniqueSlug(Property, req.companyId, project ? `${project.name} ${body.unitNumber}` : body.title),
      status: 'available',
      statusChangedAt: now,
      priceHistory: [{ priceMinor: body.priceMinor, changedBy: req.user._id, changedAt: now, reason: 'Initial price' }],
      createdBy: req.user._id,
    });
  } catch (error) {
    throw duplicateUnit(error);
  }
  await recordPrice({ property, kind: 'initial', toPriceMinor: body.priceMinor, reason: 'Initial price', actor: req.user });
  await recordStatusEvent({ companyId: req.companyId, propertyId: property._id, projectId: property.projectId, kind: 'created', toStatus: 'available', actor: req.user });
  await writeAudit({
    req,
    action: 'property.create',
    entityType: 'Property',
    entityId: property._id,
    summary: `Created property ${property.title}`,
    after: serializeProperty(property),
  });
  return getProperty({ req, id: property._id });
}

export async function updateProperty({ req, id, body }) {
  const property = await load(req.companyId, id, { populate: false });
  if (property.archivedAt) throw new AppError('Archived properties are read-only. Restore it first.', { status: 409, code: 'ARCHIVED' });
  const before = serializeProperty(property);
  await assertTypeOffered({ companyId: req.companyId, kind: 'property-types', key: body.type, current: property.type });

  if ((body.projectId !== undefined || body.unitNumber !== undefined) && HELD.includes(property.status)) {
    throw new AppError('A unit with a live booking cannot be moved or renumbered', { status: 409, code: 'PROPERTY_HELD' });
  }
  if (body.projectId) await assertProject(req.companyId, body.projectId);
  if (body.projectId !== undefined) property.projectId = body.projectId ?? undefined;

  for (const key of ['title', 'type', 'listingPurpose', 'facing', 'isPublished', 'unitNumber']) {
    if (body[key] !== undefined) property[key] = body[key];
  }
  for (const key of ['configuration', 'description', 'typeOther']) if (body[key] !== undefined) property[key] = body[key] ?? undefined;
  if (property.type !== 'other') property.typeOther = undefined;
  for (const key of ['bedrooms', 'bathrooms', 'floor', 'totalFloors']) if (body[key] !== undefined) property[key] = body[key];
  if (body.amenities !== undefined) property.amenities = body.amenities;
  if (body.area) Object.assign(property.area, body.area);
  if (body.address) for (const [k, v] of Object.entries(body.address)) property.address[k] = v ?? undefined;
  if (property.floor != null && property.totalFloors != null && property.floor > property.totalFloors) {
    throw invalid('floor', 'Floor cannot be above the total floors');
  }

  try {
    await property.save();
  } catch (error) {
    if (error.name === 'ValidationError') throw invalid('unitNumber', error.message.replace(/^.*?: /, ''));
    throw duplicateUnit(error);
  }
  await writeAudit({
    req,
    action: 'property.update',
    entityType: 'Property',
    entityId: property._id,
    summary: `Updated property ${property.title}`,
    before,
    after: serializeProperty(property),
  });
  return getProperty({ req, id });
}

/** Records a new list price. History is append-only; existing bookings keep the price they were made at. */
export async function changePrice({ req, id, body }) {
  const property = await load(req.companyId, id, { populate: false });
  if (HELD.includes(property.status)) {
    throw new AppError('The price of a reserved, booked or sold unit cannot be changed', { status: 409, code: 'PROPERTY_HELD' });
  }
  if (property.priceMinor === body.priceMinor) throw invalid('priceMinor', 'The new price is the same as the current price');
  const from = property.priceMinor;
  // One atomic step: the price only changes while the unit is still free and still at the price the person saw, so a
  // booking that lands a moment earlier can never have its unit repriced underneath it.
  const updated = await Property.findOneAndUpdate(
    { _id: property._id, companyId: req.companyId, status: { $nin: HELD }, priceMinor: from },
    { $set: { priceMinor: body.priceMinor }, $push: { priceHistory: { priceMinor: body.priceMinor, changedBy: req.user._id, changedAt: new Date(), reason: body.reason } } },
    { new: true },
  );
  if (!updated) throw new AppError('This unit was just changed or reserved. Reload and try again.', { status: 409, code: 'PROPERTY_CHANGED' });
  await recordPrice({ property: updated, kind: 'change', fromPriceMinor: from, toPriceMinor: body.priceMinor, reason: body.reason, actor: req.user });
  await writeAudit({
    req,
    action: 'property.price_change',
    entityType: 'Property',
    entityId: property._id,
    summary: `Price of ${property.title} changed`,
    before: { priceMinor: from },
    after: { priceMinor: body.priceMinor },
    meta: { reason: body.reason },
  });
  return getProperty({ req, id });
}

/** The only manual status change: available <-> unavailable. Booking services own reserved/booked/sold. */
export async function setManualStatus({ req, id, body }) {
  const property = await load(req.companyId, id, { populate: false });
  if (HELD.includes(property.status) || property.activeBookingId) {
    throw new AppError('This unit is held by a booking. Its status changes through the booking.', { status: 409, code: 'PROPERTY_HELD' });
  }
  if (property.status === body.status) return getProperty({ req, id });
  const from = property.status;
  property.status = body.status;
  property.statusChangedAt = new Date();
  await property.save();
  await recordStatusEvent({ companyId: req.companyId, propertyId: property._id, projectId: property.projectId, kind: 'manual', fromStatus: from, toStatus: body.status, reason: body.reason, actor: req.user });
  await writeAudit({
    req,
    action: 'property.status_change',
    entityType: 'Property',
    entityId: property._id,
    summary: `${property.title} marked ${body.status}`,
    before: { status: from },
    after: { status: body.status },
    meta: { reason: body.reason },
  });
  return getProperty({ req, id });
}

export async function setArchived({ req, id, archived }) {
  assertCan(req, 'property:archive');
  const property = await load(req.companyId, id, { populate: false });
  if (Boolean(property.archivedAt) === archived) return getProperty({ req, id });
  if (archived && HELD.includes(property.status)) {
    throw new AppError('A unit with a live booking cannot be archived', { status: 409, code: 'PROPERTY_HELD' });
  }
  property.archivedAt = archived ? new Date() : undefined;
  try {
    await property.save();
  } catch (error) {
    throw duplicateUnit(error);
  }
  await writeAudit({
    req,
    action: archived ? 'property.archive' : 'property.restore',
    entityType: 'Property',
    entityId: property._id,
    summary: `${archived ? 'Archived' : 'Restored'} property ${property.title}`,
  });
  return getProperty({ req, id });
}

/** Slim list of units that can be booked, for pickers. */
export async function availableOptions({ req, projectId, search }) {
  const pid = asObjectId(projectId);
  const filter = { companyId: req.companyId, status: 'available', archivedAt: null, ...(pid ? { projectId: pid } : {}), ...buildSearchFilter(search, ['title', 'unitNumber']) };
  const rows = await Property.find(filter).populate(POPULATE).sort({ title: 1 }).limit(50);
  return rows.map((p) => ({ id: p._id.toString(), title: p.title, unitNumber: p.unitNumber ?? null, projectName: p.projectId?.name ?? null, priceMinor: p.priceMinor }));
}
