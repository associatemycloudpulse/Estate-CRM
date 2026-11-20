// A user's profile photo: one square image per person, set from the Profile settings page.
// The browser crops to a square before uploading; the server re-checks everything (real image type, square, sensible
// size) because the browser is never trusted. The file is kept through the shared storage helper; the user record
// keeps only its key and a version (the upload time) that screens use to know when to fetch a new picture.
import { readStream, removeFile, saveFile } from '../../helpers/storage.service.js';
import { AppError } from '../../utils/AppError.js';
import { readImageInfo } from '../../utils/imageInfo.js';
import { writeAudit } from '../audit-logs/audit.service.js';
import { User } from '../users/user.model.js';

export const AVATAR_MIN_PX = 64;
export const AVATAR_MAX_PX = 2048;
const MIME = { png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp' };

const reject = (message, code = 'INVALID_FILE', status = 422) => new AppError(message, { status, code });

export async function setAvatar({ req, file }) {
  if (!file?.buffer?.length) throw reject('Choose a photo to upload', 'FILE_REQUIRED');
  const info = readImageInfo(file.buffer);
  if (!info) throw reject('The file is not a PNG, JPG or WebP image', 'FILE_TYPE_NOT_ALLOWED');
  if (info.width !== info.height) throw reject('The photo must be square. Crop it before uploading.', 'NOT_SQUARE');
  if (info.width < AVATAR_MIN_PX || info.width > AVATAR_MAX_PX) {
    throw reject(`The photo must be between ${AVATAR_MIN_PX} and ${AVATAR_MAX_PX} pixels wide`, 'BAD_DIMENSIONS');
  }

  const user = await User.findById(req.user._id).populate('roleId');
  const previousKey = user.avatar?.storageKey;
  const storageKey = await saveFile(user.companyId.toString(), file.buffer);
  user.avatar = { storageKey, mimeType: MIME[info.type], size: file.buffer.length, updatedAt: new Date() };
  await user.save();
  if (previousKey) await removeFile(previousKey).catch(() => {}); // the old picture is no longer referenced
  await writeAudit({ req, action: 'user.avatar_update', entityType: 'User', entityId: user._id, summary: 'Changed own profile photo', meta: { size: file.buffer.length } });
  return { user: user.toSafeJSON() };
}

export async function clearAvatar({ req }) {
  const user = await User.findById(req.user._id).populate('roleId');
  const previousKey = user.avatar?.storageKey;
  if (previousKey) {
    user.avatar = undefined;
    await user.save();
    await removeFile(previousKey).catch(() => {});
    await writeAudit({ req, action: 'user.avatar_remove', entityType: 'User', entityId: user._id, summary: 'Removed own profile photo' });
  }
  return { user: user.toSafeJSON() };
}

/** The signed-in user's own picture, ready to stream. */
export async function openAvatar({ req }) {
  const user = await User.findById(req.user._id).select('avatar');
  if (!user?.avatar?.storageKey) throw new AppError('No profile photo', { status: 404, code: 'NOT_FOUND' });
  return { stream: await readStream(user.avatar.storageKey), mimeType: user.avatar.mimeType, size: user.avatar.size };
}
