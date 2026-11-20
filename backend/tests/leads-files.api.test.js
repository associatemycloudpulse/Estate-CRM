import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { AuditLog } from '../src/modules/audit-logs/audit-log.model.js';
import { Attachment } from '../src/modules/leads/attachment.model.js';
import { Lead } from '../src/modules/leads/lead.model.js';
import { cleanFileName } from '../src/modules/leads/attachments.service.js';
import { guardCell, parseCsv, toCsv } from '../src/utils/csv.js';
import { bearer, createCompanyAdmin, createLimitedUser, loginAs } from './helpers/factories.js';

const app = createApp();
const api = (method, path, token) => request(app)[method](`/api/v1${path}`).set(bearer(token));
const AGENT = ['lead:view', 'lead:create', 'lead:update'];

let seq = 0;
const phone = () => `95${String(30000000 + (seq += 1)).padStart(8, '0')}`;

const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 1)]);

const binary = (res, cb) => {
  const chunks = [];
  res.on('data', (c) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
};

let a;
let b;
let tokenA;
let tokenB;
let sourceA;
let sourceB;

const sourceOf = async (token) => (await api('get', '/settings/lookups', token)).body.data.sources.find((s) => s.name === 'Website').id;
const makeLead = async (token, sourceId, over = {}) =>
  (await api('post', '/leads', token).send({ name: 'File Lead', phone: phone(), sourceId, ...over })).body.data;
const upload = (token, leadId, buf, filename, contentType) =>
  api('post', `/leads/${leadId}/attachments`, token).attach('file', buf, { filename, contentType });

beforeAll(async () => {
  a = await createCompanyAdmin('filesA');
  b = await createCompanyAdmin('filesB');
  tokenA = await loginAs(app, a);
  tokenB = await loginAs(app, b);
  sourceA = await sourceOf(tokenA);
  sourceB = await sourceOf(tokenB);
});

describe('csv utility', () => {
  it('parses quotes, escaped quotes, embedded commas/newlines, CRLF and a BOM', () => {
    const csv = '\uFEFFname,notes\r\n"Rao, Anita","said ""hello""\nthen left"\r\nBharat,plain\r\n\r\n';
    expect(parseCsv(csv)).toEqual([
      ['name', 'notes'],
      ['Rao, Anita', 'said "hello"\nthen left'],
      ['Bharat', 'plain'],
    ]);
    expect(() => parseCsv('a,"unterminated')).toThrow(/Unterminated/);
  });

  it('round-trips and neutralises spreadsheet formulas', () => {
    expect(guardCell('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(guardCell('+91 98765')).toBe("'+91 98765");
    expect(guardCell('-5')).toBe("'-5");
    expect(guardCell('@cmd')).toBe("'@cmd");
    expect(guardCell('Anita')).toBe('Anita');
    expect(guardCell(null)).toBe('');
    const out = toCsv([['a,b', 'c"d', '=1+1']]);
    expect(out).toBe('"a,b","c""d",\'=1+1\r\n');
    expect(parseCsv(out)[0]).toEqual(['a,b', 'c"d', "'=1+1"]);
  });

  it('cleans file names', () => {
    expect(cleanFileName('../../etc/passwd')).toBe('passwd');
    expect(cleanFileName('C:\\temp\\bad<name>.pdf')).toBe('badname.pdf');
    expect(cleanFileName('')).toBe('file');
    expect(cleanFileName('x'.repeat(300)).length).toBe(120);
  });
});

describe('attachments (Part 9)', () => {
  let lead;
  beforeAll(async () => {
    lead = await makeLead(tokenA, sourceA, { ownerId: a.user._id.toString() });
  });

  it('uploads a PDF, lists it, and downloads identical bytes with safe headers', async () => {
    const up = await upload(tokenA, lead.id, PDF, 'agreement.pdf', 'application/pdf');
    expect(up.status).toBe(201);
    expect(up.body.data).toMatchObject({ name: 'agreement.pdf', mimeType: 'application/pdf', size: PDF.length, isMine: true });

    const list = await api('get', `/leads/${lead.id}/attachments`, tokenA);
    expect(list.body.data.map((f) => f.name)).toEqual(['agreement.pdf']);

    const dl = await api('get', `/leads/${lead.id}/attachments/${up.body.data.id}/download`, tokenA).buffer(true).parse(binary);
    expect(dl.status).toBe(200);
    expect(dl.body.equals(PDF)).toBe(true);
    expect(dl.headers['content-type']).toBe('application/pdf');
    expect(dl.headers['content-disposition']).toMatch(/^attachment; filename\*=UTF-8''agreement\.pdf/);
    expect(dl.headers['x-content-type-options']).toBe('nosniff');
    expect(dl.headers['cache-control']).toBe('private, no-store');

    expect(await AuditLog.countDocuments({ entityId: lead.id, action: 'lead.attachment_added' })).toBeGreaterThan(0);
    expect(await AuditLog.countDocuments({ entityId: lead.id, action: 'lead.attachment_download' })).toBe(1);
  });

  it('stores files under the server-chosen key, never the client file name', async () => {
    const up = await upload(tokenA, lead.id, PNG, '../../../evil.png', 'image/png');
    expect(up.status).toBe(201);
    expect(up.body.data.name).toBe('evil.png');
    const stored = await Attachment.findById(up.body.data.id);
    expect(stored.storageKey).toMatch(new RegExp(`^${a.company._id}/[0-9a-f-]{36}$`));
    expect(stored.storageKey).not.toContain('evil');
  });

  it('rejects disallowed types, mismatched content, empty files and missing files', async () => {
    const exe = await upload(tokenA, lead.id, Buffer.from('MZ binary'), 'run.exe', 'application/octet-stream');
    expect(exe.status).toBe(422);
    expect(exe.body.code).toBe('FILE_TYPE_NOT_ALLOWED');

    const fake = await upload(tokenA, lead.id, Buffer.from('<html><script>alert(1)</script></html>'), 'invoice.pdf', 'application/pdf');
    expect(fake.status).toBe(422);
    expect(fake.body.code).toBe('FILE_CONTENT_MISMATCH');

    const binaryTxt = await upload(tokenA, lead.id, Buffer.from([0x41, 0x00, 0x42]), 'notes.txt', 'text/plain');
    expect(binaryTxt.status).toBe(422);

    expect((await upload(tokenA, lead.id, Buffer.alloc(0), 'empty.pdf', 'application/pdf')).status).toBe(422);
    const none = await api('post', `/leads/${lead.id}/attachments`, tokenA);
    expect(none.status).toBe(422);
    expect(none.body.code).toBe('FILE_REQUIRED');
  });

  it('rejects files over 10 MB', async () => {
    const big = Buffer.concat([Buffer.from('%PDF-'), Buffer.alloc(11 * 1024 * 1024, 0x20)]);
    const res = await upload(tokenA, lead.id, big, 'big.pdf', 'application/pdf');
    expect(res.status).toBe(413);
    expect(res.body.code).toBe('FILE_TOO_LARGE');
  });

  it('applies the lead’s visibility to its files', async () => {
    const owner = await createLimitedUser(a.company, AGENT, 'fileowner');
    const stranger = await createLimitedUser(a.company, AGENT, 'filestranger');
    const tOwner = await loginAs(app, owner);
    const tStranger = await loginAs(app, stranger);
    const mine = await makeLead(tOwner, sourceA);
    const up = await upload(tOwner, mine.id, PDF, 'private.pdf', 'application/pdf');

    expect((await api('get', `/leads/${mine.id}/attachments`, tStranger)).status).toBe(404);
    expect((await api('get', `/leads/${mine.id}/attachments/${up.body.data.id}/download`, tStranger)).status).toBe(404);
    expect((await upload(tStranger, mine.id, PDF, 'x.pdf', 'application/pdf')).status).toBe(404);
    expect((await api('get', `/leads/${mine.id}/attachments/${up.body.data.id}/download`, tokenB)).status).toBe(404);
    expect((await api('delete', `/leads/${mine.id}/attachments/${up.body.data.id}`, tokenB)).status).toBe(404);
    expect((await api('get', `/leads/${mine.id}/attachments/${up.body.data.id}/download`, tOwner).buffer(true).parse(binary)).status).toBe(200);
  });

  it('does not serve a file through a different lead’s URL', async () => {
    const other = await makeLead(tokenA, sourceA);
    const up = await upload(tokenA, lead.id, PDF, 'bound.pdf', 'application/pdf');
    expect((await api('get', `/leads/${other.id}/attachments/${up.body.data.id}/download`, tokenA)).status).toBe(404);
  });

  it('soft-deletes: only the uploader or a lead assigner may remove, and history is kept', async () => {
    const agent = await createLimitedUser(a.company, AGENT, 'filedel', { dataScope: 'company' });
    const tAgent = await loginAs(app, agent);
    const up = await upload(tokenA, lead.id, PDF, 'removable.pdf', 'application/pdf');
    expect((await api('delete', `/leads/${lead.id}/attachments/${up.body.data.id}`, tAgent)).status).toBe(403);
    expect((await api('delete', `/leads/${lead.id}/attachments/${up.body.data.id}`, tokenA)).status).toBe(200);
    expect((await api('get', `/leads/${lead.id}/attachments`, tokenA)).body.data.some((f) => f.id === up.body.data.id)).toBe(false);
    expect((await Attachment.findById(up.body.data.id)).deletedAt).toBeTruthy();
    expect((await api('get', `/leads/${lead.id}/attachments/${up.body.data.id}/download`, tokenA)).status).toBe(404);
    expect(await AuditLog.countDocuments({ entityId: lead.id, action: 'lead.attachment_removed' })).toBeGreaterThan(0);
  });

  it('needs lead:update to upload and refuses archived leads', async () => {
    const viewer = await createLimitedUser(a.company, ['lead:view'], 'fileview', { dataScope: 'company' });
    expect((await upload(await loginAs(app, viewer), lead.id, PDF, 'v.pdf', 'application/pdf')).status).toBe(403);
    const archived = await makeLead(tokenA, sourceA);
    await api('post', `/leads/${archived.id}/archive`, tokenA);
    expect((await upload(tokenA, archived.id, PDF, 'late.pdf', 'application/pdf')).status).toBe(409);
  });
});

describe('lead import (Part 9)', () => {
  const header = 'name,phone,email,source,priority,city,purpose,budgetMin,budgetMax,tags';
  const send = (token, csv, fields = {}, filename = 'leads.csv') => {
    let req = api('post', '/leads/import', token).attach('file', Buffer.from(csv), { filename, contentType: 'text/csv' });
    for (const [k, v] of Object.entries(fields)) req = req.field(k, v);
    return req;
  };

  it('provides a CSV template with the expected columns', async () => {
    const res = await api('get', '/leads/import/template', tokenA);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    const rows = parseCsv(res.text);
    expect(rows[0]).toEqual(expect.arrayContaining(['name', 'phone', 'source', 'budgetMin']));
    expect(rows).toHaveLength(2);
  });

  it('previews without creating anything, reporting valid, invalid and duplicate rows', async () => {
    const existing = phone();
    await makeLead(tokenA, sourceA, { phone: existing });
    const fresh = phone();
    const csv = [
      header,
      `Good One,${fresh},good@test.local,Website,hot,Noida,buy,5000000,9000000,vip;nri`,
      `Bad Phone,12,,Website,,,,,,`,
      `Unknown Source,${phone()},,Telepathy,,,,,,`,
      `Bad Budget,${phone()},,Website,,,buy,abc,,`,
      `Existing,${existing},,Website,,,,,,`,
      `Same In File,${fresh},,Website,,,,,,`,
    ].join('\n');
    const before = await Lead.countDocuments({ companyId: a.company._id });
    const res = await send(tokenA, csv, { dryRun: 'true' });
    expect(res.status).toBe(200);
    const r = res.body.data;
    expect(r).toMatchObject({ dryRun: true, total: 6, valid: 1, duplicates: 2, invalid: 3, created: 0 });
    expect(r.errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ row: 3, field: 'phone' }),
        expect.objectContaining({ row: 4, field: 'source', message: 'Unknown source "Telepathy"' }),
        expect.objectContaining({ row: 5, field: 'budgetMin' }),
      ]),
    );
    expect(r.duplicateRows.map((d) => d.where).sort()).toEqual(['earlier in file', 'existing lead']);
    expect(await Lead.countDocuments({ companyId: a.company._id })).toBe(before);
  });

  it('imports valid rows, converts budgets, splits tags, marks them imported, and audits', async () => {
    const p = phone();
    const csv = `${header}\nBulk One,${p},bulk@test.local,Website,hot,Pune,invest,5000000,9000000,vip;nri\n`;
    const res = await send(tokenA, csv, { dryRun: 'false' });
    expect(res.body.data).toMatchObject({ dryRun: false, created: 1, invalid: 0 });
    const lead = await Lead.findOne({ companyId: a.company._id, email: 'bulk@test.local' });
    expect(lead).toMatchObject({ name: 'Bulk One', priority: 'hot', createdVia: 'import' });
    expect(lead.requirement).toMatchObject({ purpose: 'invest', budgetMinMinor: 500_000_000, budgetMaxMinor: 900_000_000 });
    expect(lead.tags).toEqual(['vip', 'nri']);
    expect(lead.location.city).toBe('Pune');
    const audit = await AuditLog.findOne({ companyId: a.company._id, action: 'lead.import' }).sort({ createdAt: -1 });
    expect(audit.meta).toMatchObject({ fileName: 'leads.csv', created: 1 });
  });

  it('skips duplicates by default and creates them on request', async () => {
    const p = phone();
    await makeLead(tokenA, sourceA, { phone: p });
    const csv = `${header}\nDup Person,${p},,Website,,,,,,\n`;
    const skipped = await send(tokenA, csv, { dryRun: 'false' });
    expect(skipped.body.data).toMatchObject({ created: 0, duplicates: 1 });
    const created = await send(tokenA, csv, { dryRun: 'false', duplicates: 'create' });
    expect(created.body.data).toMatchObject({ created: 1, duplicates: 1 });
    expect(await Lead.countDocuments({ companyId: a.company._id, phoneNormalized: (await Lead.findOne({ name: 'Dup Person' })).phoneNormalized })).toBe(2);
  });

  it('accepts alternative header names, quoted commas, a BOM and a default source', async () => {
    const csv = `\uFEFFFull Name,Mobile,Lead Source,Remarks\r\n"Rao, Anita",${phone()},,"Likes, parks"\r\n`;
    const res = await send(tokenA, csv, { dryRun: 'false' });
    expect(res.body.data).toMatchObject({ created: 1, invalid: 0 });
    const lead = await Lead.findOne({ companyId: a.company._id, name: 'Rao, Anita' });
    expect(lead.requirement.notes).toBe('Likes, parks');
  });

  it('rejects a file without name/phone columns, an empty file, too many rows and non-CSV text', async () => {
    const noCols = await send(tokenA, 'foo,bar\n1,2\n');
    expect(noCols.status).toBe(422);
    expect(noCols.body.code).toBe('MISSING_COLUMNS');
    expect((await send(tokenA, 'name,phone\n')).body.code).toBe('EMPTY_FILE');
    const many = `name,phone\n${Array.from({ length: 1001 }, (_, i) => `P${i},9${String(100000000 + i)}`).join('\n')}`;
    const tooMany = await send(tokenA, many);
    expect(tooMany.status).toBe(422);
    expect(tooMany.body.code).toBe('TOO_MANY_ROWS');
    expect((await send(tokenA, 'name,phone\n"broken,9876543210')).body.code).toBe('INVALID_CSV');
    const none = await api('post', '/leads/import', tokenA);
    expect(none.status).toBe(422);
  });

  it('only lets people with lead:assign set an owner, and resolves owners by email', async () => {
    const csv = `name,phone,owner\nOwned Lead,${phone()},${a.user.email}\n`;
    const ok = await send(tokenA, csv, { dryRun: 'false' });
    expect(ok.body.data.created).toBe(1);
    expect((await Lead.findOne({ name: 'Owned Lead' })).ownerId.toString()).toBe(a.user._id.toString());

    const bad = await send(tokenA, `name,phone,owner\nGhost Owner,${phone()},nobody@nowhere.local\n`, { dryRun: 'true' });
    expect(bad.body.data.errors[0]).toMatchObject({ field: 'owner' });

    const importer = await createLimitedUser(a.company, [...AGENT, 'lead:import'], 'importer');
    const t = await loginAs(app, importer);
    const denied = await send(t, `name,phone,owner\nNo Assign,${phone()},${a.user.email}\n`, { dryRun: 'true' });
    expect(denied.body.data.errors[0]).toMatchObject({ field: 'owner', message: 'You cannot assign leads to others' });
    const mine = await send(t, `name,phone\nAgent Import,${phone()}\n`, { dryRun: 'false' });
    expect((await Lead.findOne({ name: 'Agent Import' })).ownerId.toString()).toBe(importer.user._id.toString());
    expect(mine.body.data.created).toBe(1);
  });

  it('requires lead:import and isolates companies', async () => {
    const agent = await createLimitedUser(a.company, AGENT, 'noimport');
    const t = await loginAs(app, agent);
    expect((await send(t, `name,phone\nX,${phone()}\n`)).status).toBe(403);
    expect((await api('get', '/leads/import/template', t)).status).toBe(403);

    const csv = `name,phone,source\nB Company,${phone()},Website\n`;
    await send(tokenB, csv, { dryRun: 'false' });
    expect(await Lead.countDocuments({ companyId: b.company._id, name: 'B Company' })).toBe(1);
    expect(await Lead.countDocuments({ companyId: a.company._id, name: 'B Company' })).toBe(0);
    expect(sourceB).toBeTruthy();
  });
});

describe('lead export (Part 9)', () => {
  let c;
  let tokenC;
  let sourceC;

  beforeAll(async () => {
    c = await createCompanyAdmin('filesExport');
    tokenC = await loginAs(app, c);
    sourceC = await sourceOf(tokenC);
    await makeLead(tokenC, sourceC, { name: 'Alpha Hot', priority: 'hot', email: 'alpha@x.local', requirement: { budgetMinMinor: 5_000_000 } });
    await makeLead(tokenC, sourceC, { name: 'Beta Cold', priority: 'cold' });
    await makeLead(tokenC, sourceC, { name: '=HYPERLINK("http://evil")', priority: 'warm', tags: ['@tag'] });
  });

  it('exports CSV for the caller’s filters with readable stage names, and audits it', async () => {
    const res = await api('get', '/leads/export', tokenC);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    expect(res.headers['content-disposition']).toMatch(/^attachment; filename="leads-\d{4}-\d{2}-\d{2}\.csv"$/);
    const rows = parseCsv(res.text);
    expect(rows[0]).toEqual(expect.arrayContaining(['Lead code', 'Name', 'Phone', 'Stage', 'Priority', 'Budget min']));
    expect(rows).toHaveLength(4);
    const alpha = rows.find((r) => r[1] === 'Alpha Hot');
    expect(alpha).toEqual(expect.arrayContaining(['Website', 'New', 'hot', '50000']));

    const audit = await AuditLog.findOne({ companyId: c.company._id, action: 'lead.export' });
    expect(audit.meta.count).toBe(3);
  });

  it('applies the same filters as the list', async () => {
    const hot = parseCsv((await api('get', '/leads/export?priority=hot', tokenC)).text);
    expect(hot.slice(1).map((r) => r[1])).toEqual(['Alpha Hot']);
    const search = parseCsv((await api('get', '/leads/export?search=beta', tokenC)).text);
    expect(search).toHaveLength(2);
    expect((await api('get', '/leads/export?priority=lukewarm', tokenC)).status).toBe(422);
  });

  it('neutralises formula injection in exported cells', async () => {
    const text = (await api('get', '/leads/export', tokenC)).text;
    expect(text).not.toMatch(/(^|,)"?=HYPERLINK/m);
    expect(text).toContain(`'=HYPERLINK`);
    const rows = parseCsv(text);
    expect(rows.some((r) => r.some((cell) => cell.startsWith("'@tag")))).toBe(true);
  });

  it('limits an agent to their own leads and masks restricted fields', async () => {
    const agent = await createLimitedUser(c.company, [...AGENT, 'lead:export'], 'exportagent', {
      restrictedFields: ['lead.phone', 'lead.email'],
    });
    const t = await loginAs(app, agent);
    expect(parseCsv((await api('get', '/leads/export', t)).text)).toHaveLength(1); // header only
    await makeLead(t, sourceC, { name: 'Agent Own', phone: '9899900022', email: 'agent@own.local' });
    const rows = parseCsv((await api('get', '/leads/export', t)).text);
    expect(rows).toHaveLength(2);
    expect(rows[1].join(',')).not.toContain('9899900022');
    expect(rows[1].join(',')).not.toContain('agent@own.local');
    expect(rows[1][2]).toContain('•');
  });

  it('requires lead:export and never includes another company', async () => {
    const agent = await createLimitedUser(c.company, AGENT, 'noexport', { dataScope: 'company' });
    expect((await api('get', '/leads/export', await loginAs(app, agent))).status).toBe(403);
    expect((await request(app).get('/api/v1/leads/export')).status).toBe(401);
    const other = parseCsv((await api('get', '/leads/export?search=Alpha', tokenB)).text);
    expect(other).toHaveLength(1);
  });
});
