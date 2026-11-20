import multer from 'multer';
import { AppError } from '../utils/AppError.js';

function build(maxBytes) {
  const upload = multer({ storage: multer.memoryStorage(), limits: maxBytes ? { fileSize: maxBytes, files: 1 } : { files: 1 } }).single('file');
  return (req, res, next) => {
    upload(req, res, (error) => {
      if (!error) return next();
      if (error.code === 'LIMIT_FILE_SIZE') {
        return next(new AppError(`The file is too large (max ${Math.round(maxBytes / (1024 * 1024))} MB)`, { status: 413, code: 'FILE_TOO_LARGE' }));
      }
      return next(new AppError('Could not read the upload', { status: 400, code: 'UPLOAD_FAILED' }));
    });
  };
}

/** Lead documents: up to 10 MB. */
export const uploadDocument = build(10 * 1024 * 1024);
/** Project and property photos: up to 5 MB each. */
export const uploadImage = build(5 * 1024 * 1024);
/** Profile photos: up to 2 MB (the browser sends a 512 px square, far smaller). */
export const uploadAvatar = build(2 * 1024 * 1024);
/** Lead imports (CSV / XLSX): up to 10 MB (the file is held in memory). */
export const uploadCsv = build(10 * 1024 * 1024);
