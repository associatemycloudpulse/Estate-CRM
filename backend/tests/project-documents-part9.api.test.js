// Part 09: project brochure and floor plans (secure uploads).
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { bearer, createCompanyAdmin, createLimitedUser, loginAs } from './helpers/factories.js';

const app = createApp();
const api = (method, path, token) => request(app)[method](`/api/v1${path}`).set(bearer(token));

const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n');
// A 1x1 PNG.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

let a;
let b;
let tokenA;
let tokenB;
let project;

const upload = (token, projectId, { kind, name, buffer, type = 'application/octet-stream' }) => {
  let req = api('post', `/projects/${projectId}/documents`, token);
  if (kind) req = req.field('kind', kind);
  return req.attach('file', buffer, { filename: name, contentType: type });
};

beforeAll(async () => {
  a = await createCompanyAdmin('docA');
  b = await createCompanyAdmin('docB');
  tokenA = await loginAs(app, a);
  tokenB = await loginAs(app, b);
  project = (await api('post', '/projects', tokenA).send({ name: 'Document Towers', address: { city: 'Pune' } })).body.data;
});

describe('project brochure and floor plans', () => {
  it('uploads a brochure PDF, lists it apart from the photo gallery, and serves it safely', async () => {
    const res = await upload(tokenA, project.id, { kind: 'brochure', name: 'brochure.pdf', buffer: PDF, type: 'application/pdf' });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ kind: 'brochure', mimeType: 'application/pdf', isCover: false, name: 'brochure.pdf' });

    const list = await api('get', `/projects/${project.id}/documents?kind=brochure`, tokenA);
    expect(list.body.data).toHaveLength(1);
    expect((await api('get', `/projects/${project.id}/documents?kind=floor_plan`, tokenA)).body.data).toHaveLength(0);
    expect((await api('get', `/projects/${project.id}/photos`, tokenA)).body.data).toHaveLength(0); // never mixed into the gallery

    const file = await api('get', `/projects/${project.id}/documents/${res.body.data.id}/file`, tokenA);
    expect(file.status).toBe(200);
    expect(file.headers['content-type']).toContain('application/pdf');
    expect(file.headers['x-content-type-options']).toBe('nosniff');
    expect(file.headers['content-security-policy']).toContain('sandbox');
    expect(file.headers['content-disposition']).toContain('brochure.pdf');
  });

  it('accepts floor plans as PDF or image, but a brochure only as PDF', async () => {
    expect((await upload(tokenA, project.id, { kind: 'floor_plan', name: 'plan-2bhk.png', buffer: PNG, type: 'image/png' })).status).toBe(201);
    expect((await upload(tokenA, project.id, { kind: 'floor_plan', name: 'plan-3bhk.pdf', buffer: PDF, type: 'application/pdf' })).status).toBe(201);
    const wrong = await upload(tokenA, project.id, { kind: 'brochure', name: 'brochure.png', buffer: PNG, type: 'image/png' });
    expect(wrong.status).toBe(422);
    expect(wrong.body.code).toBe('FILE_TYPE_NOT_ALLOWED');
  });

  it('checks the real content, not the name or the declared type', async () => {
    const fake = await upload(tokenA, project.id, { kind: 'brochure', name: 'virus.pdf', buffer: Buffer.from('MZ\x90\x00 not a pdf at all'), type: 'application/pdf' });
    expect(fake.status).toBe(422);
    expect(fake.body.code).toBe('FILE_CONTENT_MISMATCH');
    const html = await upload(tokenA, project.id, { kind: 'floor_plan', name: 'plan.png', buffer: Buffer.from('<html><script>alert(1)</script></html>'), type: 'image/png' });
    expect(html.status).toBe(422);
    const exe = await upload(tokenA, project.id, { kind: 'brochure', name: 'setup.exe', buffer: PDF, type: 'application/pdf' });
    expect(exe.body.code).toBe('FILE_TYPE_NOT_ALLOWED');
    const empty = await upload(tokenA, project.id, { kind: 'brochure', name: 'empty.pdf', buffer: Buffer.alloc(0), type: 'application/pdf' });
    expect(empty.status).toBe(422);
  });

  it('refuses a missing or unknown kind, and files above 10 MB', async () => {
    expect((await upload(tokenA, project.id, { name: 'a.pdf', buffer: PDF, type: 'application/pdf' })).status).toBe(422);
    expect((await upload(tokenA, project.id, { kind: 'photo', name: 'a.pdf', buffer: PDF, type: 'application/pdf' })).status).toBe(422);
    const big = Buffer.concat([PDF, Buffer.alloc(10 * 1024 * 1024 + 1)]);
    const res = await upload(tokenA, project.id, { kind: 'brochure', name: 'big.pdf', buffer: big, type: 'application/pdf' });
    expect(res.status).toBe(413);
  });

  it('allows at most 5 brochures', async () => {
    const p = (await api('post', '/projects', tokenA).send({ name: 'Brochure Cap', address: { city: 'Pune' } })).body.data;
    for (let i = 0; i < 5; i += 1) {
      expect((await upload(tokenA, p.id, { kind: 'brochure', name: `b${i}.pdf`, buffer: PDF, type: 'application/pdf' })).status).toBe(201);
    }
    const sixth = await upload(tokenA, p.id, { kind: 'brochure', name: 'b6.pdf', buffer: PDF, type: 'application/pdf' });
    expect(sixth.status).toBe(409);
    expect(sixth.body.code).toBe('TOO_MANY_FILES');
  });

  it('removes a document, and a document can never be the cover photo', async () => {
    const doc = (await upload(tokenA, project.id, { kind: 'floor_plan', name: 'remove-me.pdf', buffer: PDF, type: 'application/pdf' })).body.data;
    const cover = await api('post', `/projects/${project.id}/photos/${doc.id}/cover`, tokenA);
    expect(cover.status).toBe(422);
    expect((await api('delete', `/projects/${project.id}/documents/${doc.id}`, tokenA)).status).toBe(200);
    const left = await api('get', `/projects/${project.id}/documents?kind=floor_plan`, tokenA);
    expect(left.body.data.some((d) => d.id === doc.id)).toBe(false);
  });

  it('enforces permissions and company isolation', async () => {
    const viewer = await createLimitedUser(a.company, ['project:view'], 'docviewer', { dataScope: 'company' });
    const tViewer = await loginAs(app, viewer);
    const doc = (await upload(tokenA, project.id, { kind: 'brochure', name: 'perm.pdf', buffer: PDF, type: 'application/pdf' })).body.data;
    expect((await api('get', `/projects/${project.id}/documents?kind=brochure`, tViewer)).status).toBe(200);
    expect((await api('get', `/projects/${project.id}/documents/${doc.id}/file`, tViewer)).status).toBe(200);
    expect((await upload(tViewer, project.id, { kind: 'brochure', name: 'x.pdf', buffer: PDF, type: 'application/pdf' })).status).toBe(403);
    expect((await api('delete', `/projects/${project.id}/documents/${doc.id}`, tViewer)).status).toBe(403);

    expect((await api('get', `/projects/${project.id}/documents?kind=brochure`, tokenB)).status).toBe(404);
    expect((await api('get', `/projects/${project.id}/documents/${doc.id}/file`, tokenB)).status).toBe(404);
    expect((await upload(tokenB, project.id, { kind: 'brochure', name: 'x.pdf', buffer: PDF, type: 'application/pdf' })).status).toBe(404);
  });

  it('keeps archived projects read-only', async () => {
    const p = (await api('post', '/projects', tokenA).send({ name: 'Archived Docs', address: { city: 'Pune' } })).body.data;
    await api('post', `/projects/${p.id}/archive`, tokenA);
    const res = await upload(tokenA, p.id, { kind: 'brochure', name: 'late.pdf', buffer: PDF, type: 'application/pdf' });
    expect(res.status).toBe(409);
  });
});
