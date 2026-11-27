import { asyncHandler } from '../../utils/asyncHandler.js';
import * as notifications from './notifications.service.js';

/** GET /notifications: the current user's notifications (paginated, optional unread only). */
export const listNotifications = asyncHandler(async (req, res) => {
  res.json(await notifications.listNotifications({ req, query: req.validated.query }));
});

/** GET /notifications/unread-count: number for the header bell badge. */
export const unreadCount = asyncHandler(async (req, res) => {
  res.json({ data: { count: await notifications.unreadCount({ req }) } });
});

/** POST /notifications/:id/read: mark one notification as read. */
export const markRead = asyncHandler(async (req, res) => {
  res.json({ data: await notifications.markRead({ req, id: req.params.id }) });
});

/** POST /notifications/read-all: mark every notification as read. */
export const markAllRead = asyncHandler(async (req, res) => {
  res.json({ data: await notifications.markAllRead({ req }) });
});

/** DELETE /notifications/:id: remove one notification. */
export const deleteNotification = asyncHandler(async (req, res) => {
  res.json({ data: await notifications.deleteNotification({ req, id: req.params.id }) });
});

/** GET /notifications/preferences: which kinds of notification the current user receives. */
export const getPreferences = asyncHandler(async (req, res) => {
  res.json({ data: await notifications.getPreferences({ req }) });
});

/** PUT /notifications/preferences: switch groups on or off. */
export const updatePreferences = asyncHandler(async (req, res) => {
  res.json({ data: await notifications.updatePreferences({ req, groups: req.body.groups }) });
});
