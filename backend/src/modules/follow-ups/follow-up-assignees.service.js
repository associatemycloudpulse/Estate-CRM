// Who can be given a follow-up. The "Assigned to" picker, task create / edit, automation and the hand-over on
// deactivation all use these rules, so what the browser offers is exactly what the API accepts.
//
// A person can receive a task when they are active, in the same company, not the Super Admin, and may both see and work
// follow-ups (after any Super Admin restrictions). Whom the caller may choose depends on their role's data scope:
// Admin, Super Admin and company-wide roles anyone; team and branch roles their own team; everyone else only themselves.
import { SYSTEM_ROLES } from '../../constants/roles.js';
import { hasPermission } from '../../helpers/permissions.helper.js';
import { AppError } from '../../utils/AppError.js';
import { Company } from '../companies/company.model.js';
import { effectivePermissions } from '../super-admin/effective-access.js';
import { User } from '../users/user.model.js';
import { invalid } from '../leads/lead.shared.js';
import { notify } from '../notifications/notifications.service.js';
import { FollowUpEvent } from './follow-up-event.model.js';
import { FollowUp } from './follow-up.model.js';
import { countClashes, keyedTaskIds, rekeyTasks } from './follow-up.dedupe.js';

const MAX_PEOPLE = 500;
const WITH_ACCESS = [
  { path: 'roleId', select: 'name key permissions' },
  { path: 'teamId', select: 'name' },
];

const idOf = (value) => (value?._id ?? value)?.toString() ?? null;

async function disabledModulesOf(companyId) {
  const company = await Company.findById(companyId).select('controls').lean();
  return company?.controls?.disabledModules;
}

/** Why this user (loaded with their role) cannot be given a task, or null when they can. */
export function receiveProblem(user, disabledModules) {
  if (user.status !== 'active') return 'is inactive';
  const role = user.roleId;
  if (role?.key === SYSTEM_ROLES.SUPER_ADMIN) return 'is the Super Admin, who cannot be given tasks';
  const permissions = effectivePermissions({ roleKey: role?.key, rolePermissions: role?.permissions ?? [], restrictions: user.restrictions, disabledModules });
  const allowed = hasPermission(permissions, 'followup:view') && hasPermission(permissions, 'followup:manage');
  return allowed ? null : 'does not have permission to work on follow-ups';
}

/** True when the caller's role reaches this person. Choosing anyone else also needs `lead:assign` (checked separately). */
export function inAssignScope(req, user) {
  if (idOf(user) === idOf(req.user)) return true;
  if (req.roleKey === SYSTEM_ROLES.SUPER_ADMIN || req.roleKey === SYSTEM_ROLES.COMPANY_ADMIN || req.dataScope === 'company') return true;
  if (req.dataScope === 'team' || req.dataScope === 'branch') {
    return Boolean(req.user.teamId) && idOf(user.teamId) === idOf(req.user.teamId);
  }
  return false;
}

/**
 * The person who gets a task. `ownerId` is the caller's explicit choice; without it the lead's owner is used, and the
 * caller when there is no lead or no owner. With `fallbackToSelf` (a task that follows another action) an owner who
 * cannot take it is replaced by the caller and explained in `warning`, instead of failing.
 */
export async function resolveAssignee(req, lead, ownerId, { fallbackToSelf = false } = {}) {
  const self = idOf(req.user);
  const automatic = !ownerId;
  const target = idOf(ownerId) ?? idOf(lead?.ownerId) ?? self;
  const canAssign = hasPermission(req.permissions, 'lead:assign');

  if (target === self) {
    if (req.roleKey === SYSTEM_ROLES.SUPER_ADMIN) throw invalid('ownerId', 'A task cannot be assigned to the Super Admin. Choose another user');
    return { owner: req.user, warning: null };
  }
  if (!canAssign && !automatic) {
    throw new AppError('You can only schedule follow-ups for yourself', { status: 403, code: 'FORBIDDEN', details: { required: ['lead:assign'] } });
  }

  const user = await User.findOne({ _id: target, companyId: req.companyId }).populate(WITH_ACCESS);
  let problem = user ? receiveProblem(user, await disabledModulesOf(req.companyId)) : 'is not a user of your company';
  // Someone without lead:assign makes no choice: the lead's own owner gets the task wherever they sit.
  if (!problem && canAssign && !inAssignScope(req, user)) problem = 'is outside your team';
  if (!problem) return { owner: user, warning: null };

  const who = user?.name ?? 'The chosen user';
  if (automatic && fallbackToSelf && req.roleKey !== SYSTEM_ROLES.SUPER_ADMIN) {
    return { owner: req.user, warning: `The lead owner ${who} ${problem}, so the new follow-up was assigned to you.` };
  }
  throw invalid('ownerId', automatic ? `The lead owner ${who} ${problem}. Choose who should do this follow-up` : `${who} ${problem}. Choose another user`);
}

const option = (user) => ({
  id: idOf(user),
  name: user.name,
  roleName: user.roleId?.name ?? null,
  teamName: user.teamId?.name ?? null,
});

/** The people the caller may choose, and who would get the task if they choose nobody (for the lead, when given). */
export async function listAssignees({ req, lead }) {
  const canAssign = hasPermission(req.permissions, 'lead:assign');
  const [users, disabledModules] = await Promise.all([
    User.find({ companyId: req.companyId, status: 'active', ...(canAssign ? {} : { _id: req.user._id }) })
      .select('name status teamId roleId restrictions')
      .populate(WITH_ACCESS)
      .sort({ name: 1 })
      .limit(MAX_PEOPLE),
    disabledModulesOf(req.companyId),
  ]);
  const data = users.filter((u) => !receiveProblem(u, disabledModules) && inAssignScope(req, u)).map(option);

  let auto;
  try {
    const { owner } = await resolveAssignee(req, lead, undefined);
    auto = { ownerId: idOf(owner), name: owner.name, source: lead?.ownerId ? 'lead_owner' : 'me', problem: null };
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
    auto = { ownerId: null, name: null, source: lead?.ownerId ? 'lead_owner' : 'me', problem: error.details?.[0]?.message ?? error.message };
  }
  return { data, auto };
}

/** Active user of the company who can be given a task, or null. For work with no person behind it (automation). */
export async function eligibleUser(companyId, userId) {
  if (!userId) return null;
  const user = await User.findOne({ _id: userId, companyId }).populate(WITH_ACCESS);
  return user && !receiveProblem(user, await disabledModulesOf(companyId)) ? user : null;
}

/** Who takes over the pending tasks of someone being deactivated. Checked before anything is changed. */
export async function resolveHandOverTarget({ req, user, assigneeId }) {
  if (String(assigneeId) === idOf(user)) throw invalid('followUpAssigneeId', 'Choose someone else');
  const target = await User.findOne({ _id: assigneeId, companyId: req.companyId }).populate(WITH_ACCESS);
  let problem = target ? receiveProblem(target, await disabledModulesOf(req.companyId)) : 'is not a user of your company';
  if (!problem && !inAssignScope(req, target)) problem = 'is outside your team';
  if (problem) throw invalid('followUpAssigneeId', `${target?.name ?? 'The chosen user'} ${problem}. Choose another user`);
  return target;
}

/** Moves every pending task of `user` to `target`, with a history entry on each and one notification for the new person. */
export async function handOverFollowUps({ req, user, target }) {
  const filter = { companyId: req.companyId, ownerId: user._id, status: 'pending' };
  const tasks = await FollowUp.find(filter).select('leadId');
  if (!tasks.length) return { moved: 0, clashes: 0 };
  const change = target.teamId
    ? { $set: { ownerId: target._id, teamId: target.teamId._id } }
    : { $set: { ownerId: target._id }, $unset: { teamId: 1 } };
  const ids = tasks.map((t) => t._id);
  const keyed = await keyedTaskIds(req.companyId, ids);
  await FollowUp.updateMany({ ...filter, _id: { $in: ids } }, change);
  await rekeyTasks(req.companyId, keyed); // a task without a lead is matched by its owner
  const clashes = await countClashes(req.companyId, ids);
  await FollowUpEvent.insertMany(
    tasks.map((t) => ({
      companyId: req.companyId,
      followUpId: t._id,
      leadId: t.leadId,
      type: 'reassigned',
      actorId: req.user._id,
      actorName: req.user.name,
      text: `Assigned to ${target.name} (${user.name} was deactivated)`,
      data: { from: user.name, to: target.name, fromId: idOf(user), toId: idOf(target) },
    })),
  );
  if (idOf(target) !== idOf(req.user)) {
    await notify({
      companyId: req.companyId,
      userId: target._id,
      type: 'followup_assigned',
      title: `${tasks.length} follow-up${tasks.length === 1 ? '' : 's'} handed over to you`,
      body: `Previously assigned to ${user.name}`,
    });
  }
  return { moved: tasks.length, clashes };
}
