import fs from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { readImageInfo } from '../src/utils/imageInfo.js';
import { AuditLog } from '../src/modules/audit-logs/audit-log.model.js';
import { User } from '../src/modules/users/user.model.js';
import { bearer, createCompanyAdmin, createLimitedUser, loginAs } from './helpers/factories.js';

const app = createApp();
const api = (method, path, token) => request(app)[method](`/api/v1${path}`).set(bearer(token));

/* Minimal but valid image headers: enough for the server to read the type and size. */
const png = (w, h = w) => {
  const b = Buffer.alloc(64, 7);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8);
  b.write('IHDR', 12, 'ascii');
  b.writeUInt32BE(w, 16);
  b.writeUInt32BE(h, 20);
  return b;
};
const jpeg = (w, h = w) => {
  const b = Buffer.alloc(64, 0);
  b.set([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x4a, 0x46], 0); // SOI + a short APP0 segment, then the frame header
  b.set([0xff, 0xc0, 0x00, 0x11, 0x08], 8);
  b.writeUInt16BE(h, 13);
  b.writeUInt16BE(w, 15);
  return b;
};
const webpX = (w, h = w) => {
  const b = Buffer.alloc(64, 0);
  b.write('RIFF', 0, 'ascii');
  b.write('WEBP', 8, 'ascii');
  b.write('VP8X', 12, 'ascii');
  b.writeUIntLE(w - 1, 24, 3);
  b.writeUIntLE(h - 1, 27, 3);
  return b;
};
const webpLossless = (w, h = w) => {
  const b = Buffer.alloc(64, 0);
  b.write('RIFF', 0, 'ascii');
  b.write('WEBP', 8, 'ascii');
  b.write('VP8L', 12, 'ascii');
  b.writeUInt32LE((w - 1) | ((h - 1) << 14), 21);
  return b;
};
const webpLossy = (w, h = w) => {
  const b = Buffer.alloc(64, 0);
  b.write('RIFF', 0, 'ascii');
  b.write('WEBP', 8, 'ascii');
  b.write('VP8 ', 12, 'ascii');
  b.writeUInt16LE(w, 26);
  b.writeUInt16LE(h, 28);
  return b;
};

let a;
let b;
let tokenA;
let tokenB;
const upload = (token, buffer, name = 'me.png') => api('post', '/auth/avatar', token).attach('file', buffer, name);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const binary = (req) =>
  req.buffer(true).parse((r, cb) => {
    const chunks = [];
    r.on('data', (c) => chunks.push(c));
    r.on('end', () => cb(null, Buffer.concat(chunks)));
  });

beforeAll(async () => {
  a = await createCompanyAdmin('avA');
  b = await createCompanyAdmin('avB');
  tokenA = await loginAs(app, a);
  tokenB = await loginAs(app, b);
});

describe('image reader', () => {
  it('reads type and size from PNG, JPEG and every WebP flavour', () => {
    expect(readImageInfo(png(300, 200))).toEqual({ type: 'png', width: 300, height: 200 });
    expect(readImageInfo(jpeg(640, 480))).toEqual({ type: 'jpeg', width: 640, height: 480 });
    expect(readImageInfo(webpX(512))).toEqual({ type: 'webp', width: 512, height: 512 });
    expect(readImageInfo(webpLossless(100, 50))).toEqual({ type: 'webp', width: 100, height: 50 });
    expect(readImageInfo(webpLossy(256))).toEqual({ type: 'webp', width: 256, height: 256 });
  });

  it('returns null for anything else', () => {
    expect(readImageInfo(Buffer.from('GIF89a'.padEnd(40, 'x')))).toBeNull();
    expect(readImageInfo(Buffer.from('%PDF-1.4'.padEnd(40, 'x')))).toBeNull();
    expect(readImageInfo(Buffer.from('just some text, not an image at all'))).toBeNull();
    expect(readImageInfo(Buffer.alloc(10))).toBeNull(); // too short to be an image
    expect(readImageInfo(null)).toBeNull();
    const badPng = png(10);
    badPng.write('XXXX', 12, 'ascii'); // not an IHDR chunk
    expect(readImageInfo(badPng)).toBeNull();
  });
});

describe('profile photo', () => {
  it('starts without a photo', async () => {
    const me = await api('get', '/auth/me', tokenA);
    expect(me.body.data.user.avatarVersion).toBeNull();
    expect((await api('get', '/auth/avatar', tokenA)).status).toBe(404);
  });

  it('stores a square photo and returns it with the user (so the header can update at once)', async () => {
    const res = await upload(tokenA, png(256));
    expect(res.status).toBe(200);
    expect(res.body.data.user.avatarVersion).toEqual(expect.any(Number));

    const me = await api('get', '/auth/me', tokenA);
    expect(me.body.data.user.avatarVersion).toBe(res.body.data.user.avatarVersion);

    const file = await binary(api('get', '/auth/avatar', tokenA));
    expect(file.status).toBe(200);
    expect(file.headers['content-type']).toBe('image/png');
    expect(file.headers['x-content-type-options']).toBe('nosniff');
    expect(file.headers['cache-control']).toContain('private');
    expect(Buffer.compare(file.body, png(256))).toBe(0);
  });

  it('the login response carries the version too', async () => {
    const login = await request(app).post('/api/v1/auth/login').send({ email: a.email, password: a.password });
    expect(login.body.data.user.avatarVersion).toEqual(expect.any(Number));
  });

  it('replacing the photo changes the version and deletes the old file', async () => {
    const before = (await User.findById(a.user._id)).avatar;
    await sleep(5);
    const res = await upload(tokenA, jpeg(300), 'new.jpg');
    expect(res.status).toBe(200);
    expect(res.body.data.user.avatarVersion).toBeGreaterThan(before.updatedAt.getTime());
    const after = (await User.findById(a.user._id)).avatar;
    expect(after.storageKey).not.toBe(before.storageKey);
    expect(after.mimeType).toBe('image/jpeg');
    expect(fs.existsSync(path.join(process.env.UPLOAD_DIR, before.storageKey))).toBe(false);
    expect(fs.existsSync(path.join(process.env.UPLOAD_DIR, after.storageKey))).toBe(true);
  });

  it.each([
    ['PNG', () => png(128), 'image/png'],
    ['JPEG', () => jpeg(128), 'image/jpeg'],
    ['WebP (extended)', () => webpX(128), 'image/webp'],
    ['WebP (lossless)', () => webpLossless(128), 'image/webp'],
    ['WebP (lossy)', () => webpLossy(128), 'image/webp'],
  ])('accepts %s', async (_name, make, mime) => {
    const res = await upload(tokenA, make(), 'photo.bin'); // the file name does not matter, the content does
    expect(res.status).toBe(200);
    expect((await User.findById(a.user._id)).avatar.mimeType).toBe(mime);
  });

  it('refuses a photo that is not square', async () => {
    const res = await upload(tokenA, png(300, 200));
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('NOT_SQUARE');
  });

  it('refuses sizes that are too small or too large', async () => {
    expect((await upload(tokenA, png(32))).body.code).toBe('BAD_DIMENSIONS');
    expect((await upload(tokenA, png(4096))).body.code).toBe('BAD_DIMENSIONS');
    expect((await upload(tokenA, png(64))).status).toBe(200); // the limits themselves are allowed
    expect((await upload(tokenA, png(2048))).status).toBe(200);
  });

  it('refuses files that only pretend to be images', async () => {
    const fake = await upload(tokenA, Buffer.from('this is plain text'.padEnd(64, '.')), 'me.png');
    expect(fake.status).toBe(422);
    expect(fake.body.code).toBe('FILE_TYPE_NOT_ALLOWED');
    expect((await upload(tokenA, Buffer.from('GIF89a'.padEnd(64, 'x')), 'me.gif')).body.code).toBe('FILE_TYPE_NOT_ALLOWED');
    expect((await upload(tokenA, Buffer.from('%PDF-1.4'.padEnd(64, 'x')), 'me.pdf')).body.code).toBe('FILE_TYPE_NOT_ALLOWED');
  });

  it('refuses a missing, empty or oversized upload', async () => {
    expect((await api('post', '/auth/avatar', tokenA)).body.code).toBe('FILE_REQUIRED');
    expect((await upload(tokenA, Buffer.alloc(0))).status).toBe(422);
    const big = Buffer.concat([png(512), Buffer.alloc(2 * 1024 * 1024)]);
    expect((await upload(tokenA, big)).status).toBe(413);
  });

  it('a refused upload leaves the current photo untouched', async () => {
    const before = (await User.findById(a.user._id)).avatar;
    await upload(tokenA, png(300, 200));
    const after = (await User.findById(a.user._id)).avatar;
    expect(after.storageKey).toBe(before.storageKey);
    expect(after.updatedAt.getTime()).toBe(before.updatedAt.getTime());
  });

  it('removes the photo, and removing again is harmless', async () => {
    const key = (await User.findById(a.user._id)).avatar.storageKey;
    const res = await api('delete', '/auth/avatar', tokenA);
    expect(res.status).toBe(200);
    expect(res.body.data.user.avatarVersion).toBeNull();
    expect((await api('get', '/auth/avatar', tokenA)).status).toBe(404);
    expect(fs.existsSync(path.join(process.env.UPLOAD_DIR, key))).toBe(false);
    expect((await api('delete', '/auth/avatar', tokenA)).status).toBe(200);
    expect((await api('get', '/auth/me', tokenA)).body.data.user.avatarVersion).toBeNull();
  });

  it('needs a login for all three calls', async () => {
    expect((await request(app).get('/api/v1/auth/avatar')).status).toBe(401);
    expect((await request(app).post('/api/v1/auth/avatar').attach('file', png(128), 'a.png')).status).toBe(401);
    expect((await request(app).delete('/api/v1/auth/avatar')).status).toBe(401);
  });

  it('each person has their own photo: nobody can read or change another account’s', async () => {
    await upload(tokenA, png(128));
    expect((await api('get', '/auth/avatar', tokenB)).status).toBe(404); // company B's admin has none
    const agent = await createLimitedUser(a.company, ['lead:view'], 'avagent');
    const tAgent = await loginAs(app, agent);
    expect((await api('get', '/auth/avatar', tAgent)).status).toBe(404); // same company, different person
    await upload(tAgent, jpeg(128));
    const own = await binary(api('get', '/auth/avatar', tokenA));
    expect(own.headers['content-type']).toBe('image/png'); // the admin's photo was not replaced by the agent's
  });

  it('works for any role (no special permission needed for your own photo)', async () => {
    const plain = await createLimitedUser(a.company, [], 'avplain');
    const t = await loginAs(app, plain);
    expect((await upload(t, png(128))).status).toBe(200);
  });

  it('records changes in the audit log without the image', async () => {
    const entries = await AuditLog.find({ companyId: a.company._id, action: { $in: ['user.avatar_update', 'user.avatar_remove'] } }).lean();
    expect(entries.length).toBeGreaterThanOrEqual(3);
    expect(entries.some((e) => e.action === 'user.avatar_remove')).toBe(true);
    expect(JSON.stringify(entries)).not.toContain('IHDR');
  });

  it('profile edits keep the photo', async () => {
    await upload(tokenA, png(128));
    const version = (await api('get', '/auth/me', tokenA)).body.data.user.avatarVersion;
    const res = await api('patch', '/auth/profile', tokenA).send({ name: 'Renamed Admin' });
    expect(res.status).toBe(200);
    expect(res.body.data.user.avatarVersion).toBe(version);
  });
});
