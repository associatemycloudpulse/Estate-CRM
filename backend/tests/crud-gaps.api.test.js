// Edit / delete operations added for notes and notifications, and clearing optional dates.
import mongoose from 'mongoose';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { Notification } from '../src/modules/notifications/notification.model.js';
import { bearer, createCompanyAdmin, createLimitedUser, loginAs } from './helpers/factories.js';

const app = createApp();
let a;
let token;
let other;
let sources;
let lead;
const api = (method, url, t = token) => request(app)[method](`/api/v1${url}`).set(bearer(t));

beforeAll(async () => {
  a = await createCompanyAdmin('crudgaps');
  token = await loginAs(app, a);
  const user = await createLimitedUser(a.company, ['lead:view', 'lead:update', 'lead:assign', 'followup:view', 'followup:manage', 'notification:view'], 'crudgaps-other', { dataScope: 'company' });
  other = await loginAs(app, user);
  const lookups = (await api('get', '/settings/lookups')).body.data;
  sources = Object.fromEntries(lookups.sources.map((s) => [s.key, s.id]));
  const created = await api('post', '/leads').send({ name: 'Note Lead', phone: '9876500011', sourceId: sources.whatsapp });
  expect(created.status).toBe(201);
  lead = created.body.data;
});

describe('lead campaigns: clearing dates', () => {
  it('removes the dates instead of storing 1970-01-01', async () => {
    const made = await api('post', '/lead-campaigns').send({ name: 'Dated', sourceId: sources.email, startDate: '2026-12-01', endDate: '2026-12-31' });
    expect(made.status).toBe(201);
    const onlyEnd = await api('patch', `/lead-campaigns/${made.body.data.id}`).send({ startDate: '2026-12-01', endDate: null });
    expect(onlyEnd.status).toBe(200);
    expect(onlyEnd.body.data.endDate).toBeNull();
    const cleared = await api('patch', `/lead-campaigns/${made.body.data.id}`).send({ startDate: null, endDate: null });
    expect(cleared.body.data).toMatchObject({ startDate: null, endDate: null });
  });
});

describe('lead notes: edit', () => {
  it('lets the author edit, and nobody else', async () => {
    const note = (await api('post', `/leads/${lead.id}/notes`).send({ text: 'First draft' })).body.data;
    const url = `/leads/${lead.id}/notes/${note.id}`;
    const refused = await api('patch', url, other).send({ text: 'Not mine' });
    expect(refused.body).toMatchObject({ code: 'FORBIDDEN' });
    expect((await api('patch', url).send({ text: '   ' })).status).toBe(422);
    const edited = await api('patch', url).send({ text: 'Corrected', visibility: 'private' });
    expect(edited.status).toBe(200);
    expect(edited.body.data).toMatchObject({ summary: 'Corrected', visibility: 'team' });
  });
});

describe('follow-up notes: edit and delete', () => {
  it('changes the task history and the copy on the lead timeline', async () => {
    const task = await api('post', '/follow-ups').send({ title: 'Ring back', type: 'call', leadId: lead.id, dueAt: new Date(Date.now() + 86_400_000).toISOString() });
    expect(task.status).toBe(201);
    const base = `/follow-ups/${task.body.data.id}/notes`;
    const history = (await api('post', base).send({ text: 'Original remark' })).body.data;
    const note = history.find((e) => e.type === 'note');
    expect(note.isMine).toBe(true);

    expect((await api('patch', `${base}/${note.id}`, other).send({ text: 'Hijack' })).status).toBe(403);
    expect((await api('delete', `${base}/${note.id}`, other)).status).toBe(403);
    const created = history.find((e) => e.type !== 'note');
    expect((await api('delete', `${base}/${created.id}`)).status).toBe(404); // only notes can be removed

    const edited = await api('patch', `${base}/${note.id}`).send({ text: 'Updated remark' });
    expect(edited.body.data.find((e) => e.id === note.id)).toMatchObject({ text: 'Updated remark' });
    const timeline = async () => (await api('get', `/leads/${lead.id}/activities?limit=100`)).body.data.map((x) => x.summary).join('\n');
    expect(await timeline()).toContain('Updated remark');
    expect(await timeline()).not.toContain('Original remark');

    const removed = await api('delete', `${base}/${note.id}`);
    expect(removed.status).toBe(200);
    expect(removed.body.data.some((e) => e.id === note.id)).toBe(false);
    expect(await timeline()).not.toContain('Updated remark');
  });
});

describe('notifications: delete', () => {
  it('removes only your own', async () => {
    const row = await Notification.create({ companyId: a.company._id, userId: new mongoose.Types.ObjectId(a.user._id), type: 'system', title: 'Hello' });
    expect((await api('delete', `/notifications/${row._id}`, other)).status).toBe(404);
    expect((await api('delete', `/notifications/${row._id}`)).status).toBe(200);
    expect(await Notification.countDocuments({ _id: row._id })).toBe(0);
  });
});
