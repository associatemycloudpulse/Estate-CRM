// Branch settings: the company's offices. A branch with teams cannot be deleted (deactivate it instead), so a team never
// points at a branch that no longer exists.
import { AppError } from '../../utils/AppError.js';
import { writeAudit } from '../audit-logs/audit.service.js';
import { Team } from '../teams/team.model.js';
import { User } from '../users/user.model.js';
import { Branch } from './branch.model.js';

const notFound = () => new AppError('Branch not found', { status: 404, code: 'NOT_FOUND' });
const invalid = (path, message) => new AppError('Validation failed', { status: 422, code: 'VALIDATION_ERROR', details: [{ in: 'body', path, message }] });
const duplicate = (error) => (error?.code === 11000 ? invalid('name', 'A branch with this name or code already exists') : error);

export function serializeBranch(b, { teams = 0, manager } = {}) {
  return { id: b._id.toString(), name: b.name, code: b.code ?? null, city: b.city, address: b.address ?? null, phone: b.phone ?? null, managerId: b.managerId?.toString() ?? null, managerName: manager?.name ?? null, status: b.status, teamCount: teams, createdAt: b.createdAt, updatedAt: b.updatedAt };
}

async function checkManager(companyId, managerId) {
  if (!managerId) return;
  if (!(await User.exists({ _id: managerId, companyId, status: 'active' }))) throw invalid('managerId', 'Choose an active user from your company');
}

export async function listBranches({ req }) {
  const branches = await Branch.find({ companyId: req.companyId }).sort({ name: 1 });
  const counts = await Team.aggregate([{ $match: { companyId: req.companyId, branchId: { $in: branches.map((b) => b._id) } } }, { $group: { _id: '$branchId', n: { $sum: 1 } } }]);
  const byBranch = new Map(counts.map((c) => [String(c._id), c.n]));
  const managers = new Map((await User.find({ _id: { $in: branches.map((b) => b.managerId).filter(Boolean) } }).select('name')).map((u) => [String(u._id), u]));
  return branches.map((b) => serializeBranch(b, { teams: byBranch.get(String(b._id)) ?? 0, manager: managers.get(String(b.managerId)) }));
}

export async function createBranch({ req, body }) {
  await checkManager(req.companyId, body.managerId);
  let branch;
  try {
    branch = await Branch.create({ ...body, companyId: req.companyId });
  } catch (error) {
    throw duplicate(error);
  }
  await writeAudit({ req, action: 'branch.create', entityType: 'Branch', entityId: branch._id, summary: `Created branch ${branch.name}`, after: serializeBranch(branch) });
  return serializeBranch(branch);
}

export async function updateBranch({ req, id, body }) {
  const branch = await Branch.findOne({ _id: id, companyId: req.companyId });
  if (!branch) throw notFound();
  if (body.managerId) await checkManager(req.companyId, body.managerId);
  const before = serializeBranch(branch);
  for (const [key, value] of Object.entries(body)) branch.set(key, value ?? undefined);
  try {
    await branch.save();
  } catch (error) {
    throw duplicate(error);
  }
  await writeAudit({ req, action: 'branch.update', entityType: 'Branch', entityId: branch._id, summary: `Updated branch ${branch.name}`, before, after: serializeBranch(branch) });
  return serializeBranch(branch);
}

export async function deleteBranch({ req, id }) {
  const branch = await Branch.findOne({ _id: id, companyId: req.companyId });
  if (!branch) throw notFound();
  const teams = await Team.countDocuments({ companyId: req.companyId, branchId: branch._id });
  if (teams) throw new AppError(`${teams} team${teams === 1 ? ' is' : 's are'} in this branch. Move them first, or deactivate the branch instead.`, { status: 409, code: 'BRANCH_IN_USE' });
  await Branch.deleteOne({ _id: branch._id });
  await writeAudit({ req, action: 'branch.delete', entityType: 'Branch', entityId: branch._id, summary: `Deleted branch ${branch.name}`, before: serializeBranch(branch) });
  return { ok: true };
}
