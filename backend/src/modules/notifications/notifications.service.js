import { Notification, PREFERENCE_GROUPS, groupOfType } from './notification.model.js';
import { NotificationPreference } from './notification-preference.model.js';
import { emitToUser } from '../../realtime/index.js';
import { AppError } from '../../utils/AppError.js';
import { paginate } from '../../utils/pagination.js';
import { CompanySettings } from '../settings/company-settings.model.js';

/** The groups the company switched off for people who have not chosen for themselves (their own choice always wins). */
async function companyDefaultsOff(companyId) {
  const settings = await CompanySettings.findOne({ companyId }).select('notificationDefaults').lean();
  return settings?.notificationDefaults?.disabledGroups ?? [];
}

export function serializeNotification(n) {
  return {
    id: n._id.toString(),
    type: n.type,
    title: n.title,
    body: n.body ?? null,
    link: n.link?.kind ? { kind: n.link.kind, id: n.link.id } : null,
    read: Boolean(n.readAt),
    createdAt: n.createdAt,
  };
}

/** True when the person has switched this kind of notification off (access and system notices cannot be switched off). */
async function isSwitchedOff(companyId, userId, type) {
  const group = groupOfType(type);
  if (!group || group.locked) return false;
  const prefs = await NotificationPreference.findOne({ companyId, userId }).select('disabledGroups').lean();
  return Boolean((prefs ? prefs.disabledGroups : await companyDefaultsOff(companyId))?.includes(group.key));
}

/**
 * Creates an in-app notification and pushes it to the user's open sessions. Never throws.
 * A person who switched this kind off gets nothing; that is a normal outcome, so it returns `{ suppressed: true }`
 * (not null, which callers read as "could not be saved").
 */
export async function notify({ companyId, userId, type, title, body, link }) {
  try {
    if (await isSwitchedOff(companyId, userId, type)) return { suppressed: true };
    const doc = await Notification.create({ companyId, userId, type, title, body, link });
    const payload = serializeNotification(doc);
    emitToUser(userId.toString(), 'notification', payload);
    return doc;
  } catch (error) {
    console.error('[notify] failed', type, error.message);
    return null;
  }
}

export async function listNotifications({ req, query }) {
  const filter = { companyId: req.companyId, userId: req.user._id };
  // Unread wins if both are asked for; the Read list shows the most recently read first.
  if (query.unread) filter.readAt = null;
  else if (query.read) filter.readAt = { $ne: null };
  const sort = !query.unread && query.read ? { readAt: -1, createdAt: -1 } : { createdAt: -1 };
  const result = await paginate(Notification, filter, { page: query.page, limit: query.limit, sort });
  return { data: result.data.map(serializeNotification), meta: result.meta };
}

export async function unreadCount({ req }) {
  return Notification.countDocuments({ companyId: req.companyId, userId: req.user._id, readAt: null });
}

export async function markRead({ req, id }) {
  const res = await Notification.updateOne(
    { _id: id, companyId: req.companyId, userId: req.user._id },
    { $set: { readAt: new Date() } },
  );
  if (!res.matchedCount) throw new AppError('Notification not found', { status: 404, code: 'NOT_FOUND' });
  return { ok: true };
}

/** Removes one of the caller's own notifications. */
export async function deleteNotification({ req, id }) {
  const res = await Notification.deleteOne({ _id: id, companyId: req.companyId, userId: req.user._id });
  if (!res.deletedCount) throw new AppError('Notification not found', { status: 404, code: 'NOT_FOUND' });
  return { ok: true };
}

export async function markAllRead({ req }) {
  const res = await Notification.updateMany(
    { companyId: req.companyId, userId: req.user._id, readAt: null },
    { $set: { readAt: new Date() } },
  );
  return { updated: res.modifiedCount };
}

/* ---------------------------------------------------------------- preferences */

/** Every group with whether it is on for this person. Locked groups are always on. */
export async function getPreferences({ req }) {
  const prefs = await NotificationPreference.findOne({ companyId: req.companyId, userId: req.user._id }).select('disabledGroups').lean();
  const off = new Set(prefs ? prefs.disabledGroups : await companyDefaultsOff(req.companyId));
  return PREFERENCE_GROUPS.map((g) => ({ key: g.key, label: g.label, enabled: g.locked ? true : !off.has(g.key), locked: Boolean(g.locked) }));
}

/** `groups` is `{ groupKey: true|false }`; groups not mentioned keep their setting. Locked groups cannot be turned off. */
export async function updatePreferences({ req, groups }) {
  const known = new Map(PREFERENCE_GROUPS.map((g) => [g.key, g]));
  for (const [key, enabled] of Object.entries(groups)) {
    const group = known.get(key);
    if (!group) throw new AppError('Validation failed', { status: 422, code: 'VALIDATION_ERROR', details: [{ in: 'body', path: `groups.${key}`, message: 'Unknown notification group' }] });
    if (group.locked && !enabled) throw new AppError('Validation failed', { status: 422, code: 'VALIDATION_ERROR', details: [{ in: 'body', path: `groups.${key}`, message: `${group.label} cannot be switched off` }] });
  }
  const stored = await NotificationPreference.findOne({ companyId: req.companyId, userId: req.user._id }).select('disabledGroups').lean();
  const current = new Set(stored ? stored.disabledGroups : await companyDefaultsOff(req.companyId));
  for (const [key, enabled] of Object.entries(groups)) {
    if (enabled) current.delete(key);
    else current.add(key);
  }
  await NotificationPreference.updateOne(
    { companyId: req.companyId, userId: req.user._id },
    { $set: { disabledGroups: [...current] } },
    { upsert: true },
  );
  return getPreferences({ req });
}
