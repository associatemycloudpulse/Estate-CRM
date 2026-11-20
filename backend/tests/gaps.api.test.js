// Photos for projects/properties, receipt PDFs and site-visit reminders.
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { Media } from '../src/modules/media/media.model.js';
import { Notification } from '../src/modules/notifications/notification.model.js';
import { Payment } from '../src/modules/payments/payment.model.js';
import { formatAmount } from '../src/modules/payments/receipt.service.js';
import { SiteVisit } from '../src/modules/site-visits/site-visit.model.js';
import { runSiteVisitJobs } from '../src/modules/site-visits/jobs/site-visits.jobs.js';
import { bearer, createCompanyAdmin, createLimitedUser, loginAs } from './helpers/factories.js';

const app = createApp();
const api = (method, path, token) => request(app)[method](`/api/v1${path}`).set(bearer(token));

// Smallest buffers that pass the signature check (the service looks at the first bytes, not the whole image).
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 1)]);
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(32, 2)]);

const HOUR = 3_600_000;
let seq = 0;
const phone = () => `95${String(60000000 + (seq += 1)).padStart(8, '0')}`;

let a;
let b;
let tokenA;
let tokenB;
let sourceA;
let projectId;
let propertyId;

const upload = (token, base, id, buffer = PNG, filename = 'front.png') =>
  api('post', `/${base}/${id}/photos`, token).attach('file', buffer, filename);

beforeAll(async () => {
  await Media.init();
  a = await createCompanyAdmin('gapA');
  b = await createCompanyAdmin('gapB');
  tokenA = await loginAs(app, a);
  tokenB = await loginAs(app, b);
  sourceA = (await api('get', '/settings/lookups', tokenA)).body.data.sources[0].id;
  projectId = (await api('post', '/projects', tokenA).send({ name: 'Gap Heights', address: { city: 'Pune' } })).body.data.id;
  propertyId = (await api('post', '/properties', tokenA).send({ projectId, unitNumber: 'G-1', title: 'Gap Unit', type: 'apartment', priceMinor: 500_000_000 })).body.data.id;
});

describe('photos', () => {
  it('uploads to a project and a property; the first photo becomes the cover', async () => {
    const first = await upload(tokenA, 'projects', projectId);
    expect(first.status).toBe(201);
    expect(first.body.data).toMatchObject({ name: 'front.png', mimeType: 'image/png', isCover: true });
    const second = await upload(tokenA, 'projects', projectId, JPG, 'side.jpg');
    expect(second.body.data.isCover).toBe(false);

    const onProperty = await upload(tokenA, 'properties', propertyId);
    expect(onProperty.status).toBe(201);

    const list = await api('get', `/projects/${projectId}/photos`, tokenA);
    expect(list.body.data.map((m) => m.name)).toEqual(['front.png', 'side.jpg']); // cover first
  });

  it('serves the image back with safe headers', async () => {
    const list = (await api('get', `/properties/${propertyId}/photos`, tokenA)).body.data;
    const res = await api('get', `/properties/${propertyId}/photos/${list[0].id}/file`, tokenA).buffer(true).parse((r, cb) => {
      const chunks = [];
      r.on('data', (c) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('image/png');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(Buffer.compare(res.body, PNG)).toBe(0);
  });

  it('rejects wrong types, fake content, empty files and missing files', async () => {
    expect((await upload(tokenA, 'projects', projectId, Buffer.from('%PDF-1.4'), 'plan.pdf')).status).toBe(422);
    expect((await upload(tokenA, 'projects', projectId, Buffer.from('not an image'), 'fake.png')).body.code).toBe('FILE_CONTENT_MISMATCH');
    expect((await upload(tokenA, 'projects', projectId, Buffer.alloc(0), 'empty.png')).status).toBe(422);
    expect((await api('post', `/projects/${projectId}/photos`, tokenA)).body.code).toBe('FILE_REQUIRED');
  });

  it('rejects a file over 5 MB', async () => {
    const big = Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)]);
    const res = await upload(tokenA, 'projects', projectId, big, 'big.png');
    expect(res.status).toBe(413);
  });

  it('keeps companies apart and enforces permissions', async () => {
    expect((await upload(tokenB, 'projects', projectId)).status).toBe(404);
    expect((await api('get', `/projects/${projectId}/photos`, tokenB)).status).toBe(404);

    const viewer = await createLimitedUser(a.company, ['project:view', 'property:view'], 'gapview');
    const tViewer = await loginAs(app, viewer);
    expect((await api('get', `/projects/${projectId}/photos`, tViewer)).status).toBe(200);
    expect((await upload(tViewer, 'projects', projectId)).status).toBe(403);
    const nobody = await createLimitedUser(a.company, ['lead:view'], 'gapnone');
    expect((await api('get', `/projects/${projectId}/photos`, await loginAs(app, nobody))).status).toBe(403);
    expect((await request(app).get(`/api/v1/projects/${projectId}/photos`)).status).toBe(401);
  });

  it('changes the cover and promotes another photo when the cover is removed', async () => {
    const list = (await api('get', `/projects/${projectId}/photos`, tokenA)).body.data;
    const [cover, other] = list;
    expect((await api('post', `/projects/${projectId}/photos/${other.id}/cover`, tokenA)).body.data.isCover).toBe(true);
    const after = (await api('get', `/projects/${projectId}/photos`, tokenA)).body.data;
    expect(after.filter((m) => m.isCover)).toHaveLength(1);
    expect(after[0].id).toBe(other.id);

    expect((await api('delete', `/projects/${projectId}/photos/${other.id}`, tokenA)).status).toBe(200);
    const left = (await api('get', `/projects/${projectId}/photos`, tokenA)).body.data;
    expect(left).toHaveLength(1);
    expect(left[0]).toMatchObject({ id: cover.id, isCover: true });
    expect((await api('get', `/projects/${projectId}/photos/${other.id}/file`, tokenA)).status).toBe(404);
  });

  it('refuses changes while the project is archived but still lists photos', async () => {
    const p = (await api('post', '/projects', tokenA).send({ name: 'Archived Gap', address: { city: 'Pune' } })).body.data.id;
    await upload(tokenA, 'projects', p);
    await api('post', `/projects/${p}/archive`, tokenA);
    expect((await upload(tokenA, 'projects', p)).body.code).toBe('ARCHIVED');
    expect((await api('get', `/projects/${p}/photos`, tokenA)).body.data).toHaveLength(1);
  });

  it('limits a gallery to 20 photos and rejects a bad id', async () => {
    const p = (await api('post', '/projects', tokenA).send({ name: 'Full Gap', address: { city: 'Pune' } })).body.data.id;
    for (let i = 0; i < 20; i += 1) expect((await upload(tokenA, 'projects', p)).status).toBe(201);
    expect((await upload(tokenA, 'projects', p)).status).toBe(409);
    expect((await api('get', '/projects/nope/photos', tokenA)).status).toBe(422);
  });
});

describe('receipts', () => {
  const FINANCE = ['lead:view', 'booking:view', 'payment:view'];
  const newBooking = async () => {
    const lead = (await api('post', '/leads', tokenA).send({ name: 'Receipt Buyer', phone: phone(), sourceId: sourceA })).body.data;
    const unit = (await api('post', '/properties', tokenA).send({ projectId, unitNumber: `R-${(seq += 1)}`, title: `Receipt Unit ${seq}`, type: 'apartment', priceMinor: 600_000_000 })).body.data;
    return (await api('post', '/bookings', tokenA).send({ leadId: lead.id, propertyId: unit.id, bookingAmountMinor: 100_000_000 })).body.data;
  };
  const binary = (req) =>
    req.buffer(true).parse((r, cb) => {
      const chunks = [];
      r.on('data', (c) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    });

  let instalment;
  let transaction;
  it('downloads a PDF for a recorded payment', async () => {
    const booking = await newBooking();
    instalment = (await api('get', `/bookings/${booking.id}/payments`, tokenA)).body.data[0];
    const paid = await api('post', `/payments/${instalment.id}/transactions`, tokenA).send({ amountMinor: 100_000_000, paidAt: new Date().toISOString(), mode: 'upi', referenceNo: 'UPI-9' });
    expect(paid.status).toBe(201);
    transaction = paid.body.data.transactions[0];

    const res = await binary(api('get', `/payments/${instalment.id}/transactions/${transaction.id}/receipt`, tokenA));
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.headers['content-disposition']).toContain(`${transaction.receiptNo}.pdf`);
    expect(res.body.subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('still produces a PDF after the transaction is voided', async () => {
    const voided = await api('post', `/payments/${instalment.id}/transactions/${transaction.id}/void`, tokenA).send({ reason: 'Wrong amount entered' });
    expect(voided.status).toBe(200);
    const res = await binary(api('get', `/payments/${instalment.id}/transactions/${transaction.id}/receipt`, tokenA));
    expect(res.status).toBe(200);
    expect(res.body.subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('404s for unknown transactions, other companies and out-of-scope viewers; 403 without permission', async () => {
    expect((await api('get', `/payments/${instalment.id}/transactions/${'a'.repeat(24)}/receipt`, tokenA)).status).toBe(404);
    expect((await api('get', `/payments/${instalment.id}/transactions/${transaction.id}/receipt`, tokenB)).status).toBe(404);
    const noPay = await createLimitedUser(a.company, ['lead:view'], 'gapnopay');
    expect((await api('get', `/payments/${instalment.id}/transactions/${transaction.id}/receipt`, await loginAs(app, noPay))).status).toBe(403);
    const ownOnly = await createLimitedUser(a.company, FINANCE, 'gapown');
    expect((await api('get', `/payments/${instalment.id}/transactions/${transaction.id}/receipt`, await loginAs(app, ownOnly))).status).toBe(404); // not their booking
    expect((await request(app).get(`/api/v1/payments/${instalment.id}/transactions/${transaction.id}/receipt`)).status).toBe(401);
  });

  it('records the download in the audit log and formats amounts in Indian grouping', async () => {
    const { AuditLog } = await import('../src/modules/audit-logs/audit-log.model.js');
    expect(await AuditLog.countDocuments({ companyId: a.company._id, action: 'payment.receipt_download' })).toBeGreaterThan(0);
    expect(formatAmount(12_345_678, 'INR')).toBe('INR 1,23,456.78');
    expect(await Payment.countDocuments({ companyId: a.company._id })).toBeGreaterThan(0);
  });
});

describe('site-visit reminders', () => {
  const book = async (hoursAhead, over = {}) => {
    const lead = (await api('post', '/leads', tokenA).send({ name: 'Reminder Lead', phone: phone(), sourceId: sourceA })).body.data;
    const res = await api('post', '/site-visits', tokenA).send({ leadId: lead.id, projectId, scheduledAt: new Date(Date.now() + hoursAhead * HOUR).toISOString(), force: true, ...over });
    expect(res.status).toBe(201);
    return res.body.data;
  };
  const reminders = (visitCode) => Notification.countDocuments({ companyId: a.company._id, type: 'visit_reminder', body: new RegExp(visitCode) });

  it('reminds the agent once for a visit within the hour, not for later ones', async () => {
    const soon = await book(0.5);
    const later = await book(5);
    const stats = await runSiteVisitJobs();
    expect(stats.reminders).toBeGreaterThanOrEqual(1);
    expect(await reminders(soon.visitCode)).toBe(1);
    expect(await reminders(later.visitCode)).toBe(0);

    await runSiteVisitJobs(); // running again must not duplicate
    expect(await reminders(soon.visitCode)).toBe(1);
    expect((await SiteVisit.findById(soon.id)).reminderSentAt).toBeTruthy();
  });

  it('does not remind for cancelled visits, and sends again after a reschedule', async () => {
    const cancelled = await book(0.4);
    await api('post', `/site-visits/${cancelled.id}/cancel`, tokenA).send({ reason: 'Customer busy' });
    await runSiteVisitJobs();
    expect(await reminders(cancelled.visitCode)).toBe(0);

    const moved = await book(0.3);
    await runSiteVisitJobs();
    expect(await reminders(moved.visitCode)).toBe(1);
    const resched = await api('post', `/site-visits/${moved.id}/reschedule`, tokenA).send({ scheduledAt: new Date(Date.now() + 0.6 * HOUR).toISOString(), reason: 'Traffic', force: true });
    expect(resched.status).toBe(200);
    expect((await SiteVisit.findById(moved.id)).reminderSentAt).toBeFalsy();
    await runSiteVisitJobs();
    expect(await reminders(moved.visitCode)).toBe(2);
  });

  it('ignores visits that already started', async () => {
    const visit = await book(0.2);
    await SiteVisit.updateOne({ _id: visit.id }, { $set: { scheduledAt: new Date(Date.now() - HOUR) } });
    await runSiteVisitJobs();
    expect(await reminders(visit.visitCode)).toBe(0);
  });

  it('shows the reminder in the agent’s notifications', async () => {
    const list = await api('get', '/notifications', tokenA);
    expect(list.status).toBe(200);
    expect(list.body.data.some((n) => n.type === 'visit_reminder')).toBe(true);
  });
});
