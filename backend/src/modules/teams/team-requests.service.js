// New-team requests: a leader asks, an Admin or Super Admin approves or rejects.
import { SYSTEM_ROLES } from '../../constants/roles.js';
import { AppError } from '../../utils/AppError.js';
import { paginate } from '../../utils/pagination.js';
import { writeAudit } from '../audit-logs/audit.service.js';
import { notify } from '../notifications/notifications.service.js';
import { Role } from '../roles/role.model.js';
import { superAdminUserIds } from '../users/hidden-users.js';
import { User } from '../users/user.model.js';
import { hasTeamAdminRights, isSuperAdmin } from './team-access.js';
import { TeamRequest } from './team-request.model.js';
import { Team } from './team.model.js';

const MAX_PENDING_PER_PERSON = 5;
const MAX_NOTIFIED_ADMINS = 20;
const POPULATE = [
  { path: 'requestedBy', select: 'name' },
  { path: 'decidedBy', select: 'name' },
];

const duplicate = (message = 'A team with this name already exists') => new AppError(message, { status: 409, code: 'DUPLICATE' });
const alreadyDecided = () => new AppError('This request has already been decided', { status: 409, code: 'ALREADY_DECIDED' });

const person = (value, hidden) => {
  if (!value) return null;
  const id = String(value._id ?? value);
  // A Super Admin's account is not shown to anyone else.
  return hidden.has(id) ? { id: null, name: 'Administrator' } : { id, name: value.name ?? null };
};

async function hiddenIds(req) {
  return isSuperAdmin(req.roleKey) ? new Set() : new Set((await superAdminUserIds(req.companyId)).map(String));
}

const serialize = (r, hidden) => ({
  id: r._id.toString(),
  name: r.name,
  description: r.description ?? null,
  status: r.status,
  requestedBy: person(r.requestedBy, hidden),
  decidedBy: person(r.decidedBy, hidden),
  decidedAt: r.decidedAt ?? null,
  decisionNote: r.decisionNote ?? null,
  teamId: r.teamId?.toString() ?? null,
  createdAt: r.createdAt,
});

async function present(req, id) {
  const saved = await TeamRequest.findOne({ _id: id, companyId: req.companyId }).populate(POPULATE).lean();
  return serialize(saved, await hiddenIds(req));
}

/** Admins see every request of the company; everyone else only their own (filtered in the query). */
export async function listTeamRequests({ req, query }) {
  const filter = { companyId: req.companyId };
  if (!hasTeamAdminRights(req, 'view')) filter.requestedBy = req.user._id;
  if (query.status) filter.status = query.status;
  const [result, hidden] = await Promise.all([
    paginate(TeamRequest, filter, { page: query.page, limit: query.limit, sort: { createdAt: -1 }, populate: POPULATE }),
    hiddenIds(req),
  ]);
  return { data: result.data.map((r) => serialize(r, hidden)), meta: result.meta };
}

async function notifyAdmins(req, request) {
  const roles = await Role.find({ companyId: req.companyId, key: { $in: [SYSTEM_ROLES.COMPANY_ADMIN, SYSTEM_ROLES.SUPER_ADMIN] } }).distinct('_id');
  const admins = await User.find({ companyId: req.companyId, roleId: { $in: roles }, status: 'active', _id: { $ne: req.user._id } })
    .select('_id')
    .limit(MAX_NOTIFIED_ADMINS)
    .lean();
  await Promise.all(
    admins.map((admin) =>
      notify({
        companyId: req.companyId,
        userId: admin._id,
        type: 'system',
        title: `New team request: ${request.name}`,
        body: `${req.user.name} asked for a new team. Approve or reject it.`,
      }),
    ),
  );
}

export async function createTeamRequest({ req, body }) {
  const { companyId } = req;
  const [taken, open] = await Promise.all([
    Team.exists({ companyId, name: body.name }),
    TeamRequest.countDocuments({ companyId, requestedBy: req.user._id, status: 'pending' }),
  ]);
  if (taken) throw duplicate();
  if (open >= MAX_PENDING_PER_PERSON) {
    throw new AppError(`You already have ${open} requests waiting for approval`, { status: 409, code: 'TOO_MANY_REQUESTS' });
  }
  let request;
  try {
    // Fields are named one by one: the requester and the status never come from the browser.
    request = await TeamRequest.create({ companyId, name: body.name, description: body.description, requestedBy: req.user._id });
  } catch (error) {
    if (error.code === 11000) throw duplicate('A request for a team with this name is already waiting for approval');
    throw error;
  }
  await writeAudit({
    req,
    action: 'team.request_created',
    entityType: 'TeamRequest',
    entityId: request._id,
    summary: `Requested a new team ${request.name}`,
    after: { name: request.name, status: request.status },
  });
  await notifyAdmins(req, request);
  return present(req, request._id);
}

async function loadForDecision(req, id) {
  const request = await TeamRequest.findOne({ _id: id, companyId: req.companyId });
  if (!request) throw new AppError('Team request not found', { status: 404, code: 'NOT_FOUND' });
  if (request.requestedBy.equals(req.user._id)) {
    throw new AppError('You cannot decide your own request', { status: 403, code: 'SELF_APPROVAL' });
  }
  return request;
}

const decision = (req, status, note) => ({ status, decidedBy: req.user._id, decidedAt: new Date(), decisionNote: note });

async function reportDecision(req, request, status, teamId) {
  await writeAudit({
    req,
    action: `team.request_${status}`,
    entityType: 'TeamRequest',
    entityId: request._id,
    summary: `${status === 'approved' ? 'Approved' : 'Rejected'} the team request ${request.name}`,
    before: { status: 'pending' },
    after: { status },
    meta: { requestedBy: request.requestedBy.toString(), teamId: teamId?.toString() },
  });
  await notify({
    companyId: req.companyId,
    userId: request.requestedBy,
    // Approval makes them a manager: `access_changed` makes their screens re-read the session at once.
    type: status === 'approved' ? 'access_changed' : 'system',
    title: `Your team request was ${status}: ${request.name}`,
    body: status === 'approved' ? 'You are the leader of the new team.' : undefined,
  });
}

/**
 * Approving is done in steps that are each safe to repeat. The status is claimed first (only an open request, or an
 * approval that stopped before its team existed), the team is created under the request's id, and only the call that
 * links the two reports success. A failure puts the request back in the queue.
 */
export async function approveTeamRequest({ req, id, note }) {
  const request = await loadForDecision(req, id);
  const { companyId } = req;
  if (!(await User.exists({ _id: request.requestedBy, companyId, status: 'active' }))) {
    throw new AppError('The person who asked is no longer active. Reject the request instead.', { status: 409, code: 'REQUESTER_INACTIVE' });
  }
  const unfinished = { _id: request._id, companyId, $or: [{ status: 'pending' }, { status: 'approved', teamId: null }] };
  const claimed = await TeamRequest.updateOne(unfinished, { $set: decision(req, 'approved', note) });
  if (!claimed.matchedCount) throw alreadyDecided();

  try {
    await Team.create({ _id: request._id, companyId, name: request.name, description: request.description, managerId: request.requestedBy });
  } catch (error) {
    // The team may already exist from an approval that stopped before linking it. Anything else undoes the claim.
    if (!(await Team.exists({ _id: request._id, companyId }))) {
      await TeamRequest.updateOne(
        { _id: request._id, companyId, teamId: null },
        { $set: { status: 'pending' }, $unset: { decidedBy: 1, decidedAt: 1, decisionNote: 1 } },
      );
      throw error.code === 11000 ? duplicate() : error;
    }
  }
  const linked = await TeamRequest.updateOne({ _id: request._id, companyId, teamId: null }, { $set: { teamId: request._id } });
  if (!linked.modifiedCount) throw alreadyDecided();

  await writeAudit({
    req,
    action: 'team.create',
    entityType: 'Team',
    entityId: request._id,
    summary: `Created team ${request.name} from a request`,
    after: { name: request.name, managerId: request.requestedBy.toString() },
  });
  await reportDecision(req, request, 'approved', request._id);
  return present(req, request._id);
}

export async function rejectTeamRequest({ req, id, note }) {
  const request = await loadForDecision(req, id);
  const result = await TeamRequest.updateOne(
    { _id: request._id, companyId: req.companyId, status: 'pending' },
    { $set: decision(req, 'rejected', note) },
  );
  if (!result.modifiedCount) throw alreadyDecided();
  await reportDecision(req, request, 'rejected');
  return present(req, request._id);
}
