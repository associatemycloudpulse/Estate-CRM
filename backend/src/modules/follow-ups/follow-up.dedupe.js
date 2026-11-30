// When two follow-up tasks are "the same task". Every path that creates or changes a task uses these rules.
//
//  - Lead task: same lead, type and due minute. For the free-form `task` type the title must match too.
//  - Task without a lead: same owner, customer (if any), title and due minute.
//  - Only open (pending, which includes in progress) tasks count: a completed or cancelled one never blocks a new one.
//
// Two layers: a query (`findDuplicate`, which also sees tasks saved before `dedupeKey` existed) and the unique partial
// index on `dedupeKey`, which settles two requests that arrive at the same moment.
import { FollowUp } from './follow-up.model.js';

const MINUTE = 60_000;
const idText = (value) => (value?._id ?? value)?.toString() ?? '';

/** Due times are compared and stored to the minute. A Date is already an instant in UTC; only seconds are dropped. */
export const toDueMinute = (date) => new Date(Math.floor(new Date(date).getTime() / MINUTE) * MINUTE);

export const normalizeTitle = (title) => String(title ?? '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();

/** The identifying fields of a loaded task, whether or not its references are populated. */
export const identityOf = (task) => ({
  leadId: (task.populated?.('leadId') ?? task.leadId) || undefined,
  customerId: (task.populated?.('customerId') ?? task.customerId) || undefined,
  ownerId: task.populated?.('ownerId') ?? task.ownerId,
  type: task.type,
  title: task.title,
  dueAt: task.dueAt,
});

export function dedupeKeyFor({ leadId, customerId, ownerId, type, title, dueAt }) {
  const due = toDueMinute(dueAt).toISOString();
  if (leadId) {
    const parts = ['lead', idText(leadId), type];
    if (type === 'task') parts.push(normalizeTitle(title));
    return JSON.stringify([...parts, due]);
  }
  return JSON.stringify(['general', idText(ownerId), idText(customerId), normalizeTitle(title), due]);
}

/** The open task that already is this one, or null. `excludeId` is the task being changed. */
export async function findDuplicate(companyId, identity, excludeId) {
  const start = toDueMinute(identity.dueAt);
  const filter = {
    companyId,
    status: 'pending',
    dueAt: { $gte: start, $lt: new Date(start.getTime() + MINUTE) },
    ...(identity.leadId ? { leadId: identity.leadId, type: identity.type } : { leadId: null, ownerId: identity.ownerId }),
  };
  if (excludeId) filter._id = { $ne: excludeId };
  const key = dedupeKeyFor(identity);
  const candidates = await FollowUp.find(filter).sort({ createdAt: 1 }).lean();
  return candidates.find((task) => dedupeKeyFor(task) === key) ?? null;
}

/** True for the database refusing a second open task with the same key (not for any other unique index). */
export const isDedupeConflict = (error) => error?.code === 11000 && Boolean(error.keyPattern?.dedupeKey || /dedupeKey/.test(error.message));

/** Which of these tasks carry a key. Read BEFORE an admin action moves them, then pass the result to `rekeyTasks`. */
export const keyedTaskIds = (companyId, ids) => FollowUp.find({ companyId, _id: { $in: ids }, dedupeKey: { $type: 'string' } }).distinct('_id');

/**
 * After a lead merge or an owner hand-over, brings the keys in line with the new lead / owner. Such an admin action is
 * never blocked: a task that now matches another one simply loses its key. Tasks that never had a key are not touched.
 */
export async function rekeyTasks(companyId, keyedIds) {
  const tasks = await FollowUp.find({ companyId, _id: { $in: keyedIds } }).lean();
  for (const task of tasks) {
    const filter = { _id: task._id, companyId };
    try {
      await FollowUp.updateOne(filter, { $set: { dedupeKey: dedupeKeyFor(task) } });
    } catch (error) {
      if (!isDedupeConflict(error)) throw error;
      await FollowUp.updateOne(filter, { $unset: { dedupeKey: 1 } });
    }
  }
}

/** How many of these open tasks now have a twin (reported to the person who merged or handed over). */
export async function countClashes(companyId, ids) {
  const tasks = await FollowUp.find({ companyId, _id: { $in: ids }, status: 'pending' }).lean();
  let clashes = 0;
  for (const task of tasks) if (await findDuplicate(companyId, task, task._id)) clashes += 1;
  return clashes;
}

/** Every set of open tasks that match each other. Read-only; used by the report script. */
export async function findDuplicateGroups(filter = {}) {
  const groups = new Map();
  const cursor = FollowUp.find({ ...filter, status: 'pending' }).sort({ createdAt: 1 }).lean().cursor();
  for await (const task of cursor) {
    const id = `${task.companyId} ${dedupeKeyFor(task)}`;
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(task);
  }
  return [...groups.values()].filter((tasks) => tasks.length > 1);
}
