import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { env } from '../config/env.js';

/**
 * Private file storage behind one small interface: saveFile / readStream / readFileBuffer / removeFile.
 *  - 'local' keeps files in the upload folder (development, one server).
 *  - 's3' keeps them in any S3-compatible bucket (AWS S3, Cloudflare R2, MinIO, Spaces). The bucket must be PRIVATE: files are
 *    never reached by a public or pre-signed URL. The API checks the person's permission and streams the bytes itself.
 * Keys are generated here, never taken from a user, so a request can neither read nor overwrite another file.
 */

const defaultDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../uploads');
const root = () => path.resolve(env.uploadDir || defaultDir);

/** Resolves a storage key to an absolute path, refusing anything that escapes the upload root. */
function resolveKey(key) {
  const base = root();
  const full = path.resolve(base, key);
  if (full !== base && !full.startsWith(base + path.sep)) throw new Error('Invalid storage key');
  return full;
}

const newKey = (companyId) => `${companyId}/${randomUUID()}`;

/* ------------------------------------------------------------------ local */

const local = {
  async save(key, buffer) {
    const full = resolveKey(key);
    await fsp.mkdir(path.dirname(full), { recursive: true });
    await fsp.writeFile(full, buffer, { flag: 'wx' });
  },
  async stream(key) {
    return fs.createReadStream(resolveKey(key));
  },
  async buffer(key) {
    return fsp.readFile(resolveKey(key));
  },
  async remove(key) {
    await fsp.rm(resolveKey(key), { force: true });
  },
};

/* --------------------------------------------------------------------- s3 */

let s3Client = null;
let s3Sdk = null;

/** The SDK is loaded only when the S3 provider is used, so local development does not need it initialised. */
async function s3() {
  if (!s3Sdk) s3Sdk = await import('@aws-sdk/client-s3');
  if (!s3Client) {
    const { bucket, ...c } = env.storage.s3;
    s3Client = new s3Sdk.S3Client({
      region: c.region,
      ...(c.endpoint ? { endpoint: c.endpoint } : {}),
      forcePathStyle: c.forcePathStyle,
      credentials: { accessKeyId: c.accessKeyId, secretAccessKey: c.secretAccessKey },
    });
  }
  return { sdk: s3Sdk, client: s3Client, bucket: env.storage.s3.bucket };
}

const remote = {
  async save(key, buffer) {
    const { sdk, client, bucket } = await s3();
    // Server-side encryption at rest, and the object is never made public.
    await client.send(new sdk.PutObjectCommand({ Bucket: bucket, Key: key, Body: buffer, ServerSideEncryption: 'AES256', ACL: 'private' }));
  },
  async stream(key) {
    const { sdk, client, bucket } = await s3();
    const res = await client.send(new sdk.GetObjectCommand({ Bucket: bucket, Key: key }));
    return res.Body instanceof Readable ? res.Body : Readable.from(res.Body);
  },
  async buffer(key) {
    const chunks = [];
    for await (const chunk of await this.stream(key)) chunks.push(chunk);
    return Buffer.concat(chunks);
  },
  async remove(key) {
    const { sdk, client, bucket } = await s3();
    await client.send(new sdk.DeleteObjectCommand({ Bucket: bucket, Key: key }));
  },
};

/** The active backend. A test can swap it with `useStorageBackend`. */
let backend = null;
const active = () => backend ?? (env.storage.provider === 's3' ? remote : local);

export function useStorageBackend(custom) {
  backend = custom;
}
export const storageProvider = () => (backend ? 'custom' : env.storage.provider);

export async function saveFile(companyId, buffer) {
  const key = newKey(companyId);
  await active().save(key, buffer);
  return key;
}

/** Resolves to a readable stream of the file. */
export async function readStream(key) {
  return active().stream(key);
}

export async function removeFile(key) {
  await active().remove(key);
}

export async function readFileBuffer(key) {
  return active().buffer(key);
}
