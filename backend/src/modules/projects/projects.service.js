import { Property } from '../properties/property.model.js';
import { Project } from './project.model.js';
import { User } from '../users/user.model.js';
import { AppError } from '../../utils/AppError.js';
import { buildSearchFilter, buildSort, escapeRegex, paginate } from '../../utils/pagination.js';
import { uniqueSlug } from '../../utils/slug.js';
import { writeAudit } from '../audit-logs/audit.service.js';
import { assertCan } from '../../helpers/permissions.helper.js';

const SORTABLE = ['name', 'createdAt', 'lifecycleStatus', 'expectedCompletionDate'];
const STATUSES = ['available', 'reserved', 'booked', 'sold', 'unavailable'];

const POPULATE = [{ path: 'managerId', select: 'name' }];

/** A project manager must be an active member of the same company. */
async function assertManager(companyId, managerId) {
  if (!managerId) return;
  const user = await User.exists({ _id: managerId, companyId, status: 'active' });
  if (!user) {
    throw new AppError('Validation failed', { status: 422, code: 'VALIDATION_ERROR', details: [{ in: 'body', path: 'managerId', message: 'Choose an active user from your company' }] });
  }
}

const notFound = () => new AppError('Project not found', { status: 404, code: 'NOT_FOUND' });

/** Unit counts per status for the given projects, computed from the inventory so they can never drift. */
async function statsFor(companyId, projectIds) {
  const rows = await Property.aggregate([
    { $match: { companyId, projectId: { $in: projectIds }, archivedAt: null } },
    { $group: { _id: { project: '$projectId', status: '$status' }, n: { $sum: 1 }, min: { $min: '$priceMinor' }, max: { $max: '$priceMinor' } } },
  ]);
  const out = new Map();
  for (const id of projectIds) out.set(String(id), { total: 0, ...Object.fromEntries(STATUSES.map((s) => [s, 0])), minPriceMinor: null, maxPriceMinor: null });
  for (const r of rows) {
    const entry = out.get(String(r._id.project));
    entry[r._id.status] = r.n;
    entry.total += r.n;
    entry.minPriceMinor = entry.minPriceMinor == null ? r.min : Math.min(entry.minPriceMinor, r.min);
    entry.maxPriceMinor = entry.maxPriceMinor == null ? r.max : Math.max(entry.maxPriceMinor, r.max);
  }
  return out;
}

export function serializeProject(p, stats) {
  return {
    id: p._id.toString(),
    name: p.name,
    slug: p.slug,
    description: p.description ?? null,
    developerName: p.developerName ?? null,
    rera: { number: p.rera?.number ?? null, validUntil: p.rera?.validUntil ?? null },
    address: {
      line1: p.address?.line1 ?? null,
      locality: p.address?.locality ?? null,
      city: p.address?.city,
      state: p.address?.state ?? null,
      pincode: p.address?.pincode ?? null,
    },
    lifecycleStatus: p.lifecycleStatus,
    projectType: p.projectType ?? 'residential',
    managerId: (p.managerId?._id ?? p.managerId)?.toString() ?? null,
    managerName: p.managerId?.name ?? null,
    coordinates: p.coordinates?.lat != null && p.coordinates?.lng != null ? { lat: p.coordinates.lat, lng: p.coordinates.lng } : null,
    expectedCompletionDate: p.expectedCompletionDate ?? null,
    amenities: p.amenities ?? [],
    isPublished: p.isPublished,
    archivedAt: p.archivedAt ?? null,
    stats: stats ?? undefined,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  };
}

async function load(companyId, id) {
  const project = await Project.findOne({ _id: id, companyId }).populate(POPULATE);
  if (!project) throw notFound();
  return project;
}

export async function listProjects({ req, query }) {
  const filter = { companyId: req.companyId, ...buildSearchFilter(query.search, ['name', 'developerName', 'address.city']) };
  if (query.lifecycleStatus) filter.lifecycleStatus = query.lifecycleStatus;
  if (query.projectType) filter.projectType = query.projectType;
  if (query.managerId) filter.managerId = query.managerId;
  if (query.city) filter['address.city'] = new RegExp(`^${escapeRegex(query.city)}$`, 'i');
  if (query.isPublished !== undefined) filter.isPublished = query.isPublished;
  if (query.archived === 'exclude') filter.archivedAt = null;
  if (query.archived === 'only') filter.archivedAt = { $ne: null };

  const result = await paginate(Project, filter, {
    page: query.page,
    limit: query.limit,
    sort: buildSort(query.sort, SORTABLE, { name: 1 }),
    populate: POPULATE,
    lean: false,
  });
  const stats = await statsFor(req.companyId, result.data.map((p) => p._id));
  return { data: result.data.map((p) => serializeProject(p, stats.get(p._id.toString()))), meta: result.meta };
}

export async function getProject({ req, id }) {
  const project = await load(req.companyId, id);
  const stats = await statsFor(req.companyId, [project._id]);
  return serializeProject(project, stats.get(project._id.toString()));
}

export async function createProject({ req, body }) {
  await assertManager(req.companyId, body.managerId);
  const project = await Project.create({
    ...body,
    companyId: req.companyId,
    slug: await uniqueSlug(Project, req.companyId, body.name),
    createdBy: req.user._id,
  });
  await writeAudit({
    req,
    action: 'project.create',
    entityType: 'Project',
    entityId: project._id,
    summary: `Created project ${project.name}`,
    after: serializeProject(project),
  });
  return getProject({ req, id: project._id });
}

export async function updateProject({ req, id, body }) {
  const project = await load(req.companyId, id);
  if (project.archivedAt) throw new AppError('Archived projects are read-only. Restore the project first.', { status: 409, code: 'ARCHIVED' });
  const before = serializeProject(project);

  if (body.managerId) await assertManager(req.companyId, body.managerId);
  for (const key of ['name', 'lifecycleStatus', 'projectType', 'isPublished']) if (body[key] !== undefined) project[key] = body[key];
  for (const key of ['description', 'developerName', 'expectedCompletionDate']) {
    if (body[key] !== undefined) project[key] = body[key] ?? undefined;
  }
  if (body.managerId !== undefined) project.managerId = body.managerId ?? undefined;
  if (body.coordinates !== undefined) project.coordinates = body.coordinates ?? undefined;
  if (body.amenities !== undefined) project.amenities = body.amenities;
  if (body.rera) {
    if (body.rera.number !== undefined) project.rera.number = body.rera.number ?? undefined;
    if (body.rera.validUntil !== undefined) project.rera.validUntil = body.rera.validUntil ?? undefined;
  }
  if (body.address) {
    for (const [k, v] of Object.entries(body.address)) project.address[k] = v ?? undefined;
  }
  await project.save();
  await writeAudit({
    req,
    action: 'project.update',
    entityType: 'Project',
    entityId: project._id,
    summary: `Updated project ${project.name}`,
    before,
    after: serializeProject(project),
  });
  return getProject({ req, id });
}

/** Projects are never deleted. Archiving is refused while any unit is held by a booking. */
export async function setArchived({ req, id, archived }) {
  assertCan(req, 'project:archive');
  const project = await load(req.companyId, id);
  if (Boolean(project.archivedAt) === archived) return getProject({ req, id });
  if (archived) {
    const held = await Property.countDocuments({
      companyId: req.companyId,
      projectId: project._id,
      status: { $in: ['reserved', 'booked', 'sold'] },
    });
    if (held) {
      throw new AppError(`${held} unit(s) are reserved, booked or sold. A project with live bookings cannot be archived.`, {
        status: 409,
        code: 'PROJECT_HAS_BOOKINGS',
      });
    }
  }
  project.archivedAt = archived ? new Date() : undefined;
  await project.save();
  await writeAudit({
    req,
    action: archived ? 'project.archive' : 'project.restore',
    entityType: 'Project',
    entityId: project._id,
    summary: `${archived ? 'Archived' : 'Restored'} project ${project.name}`,
  });
  return getProject({ req, id });
}

/** Slim list for pickers. */
export async function projectOptions({ req }) {
  const rows = await Project.find({ companyId: req.companyId, archivedAt: null }).select('name address.city').sort({ name: 1 }).limit(500);
  return rows.map((p) => ({ id: p._id.toString(), name: p.name, city: p.address?.city ?? null }));
}
