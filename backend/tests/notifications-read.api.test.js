import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { Notification } from '../src/modules/notifications/notification.model.js';
import { bearer, createCompanyAdmin, loginAs } from './helpers/factories.js';

const app = createApp();
const api = (method, path, token) => request(app)[method](`/api/v1${path}`).set(bearer(token));

let c;
let token;
let ids;

beforeAll(async () => {
  c = await createCompanyAdmin('notifRead');
  token = await loginAs(app, c);
  const make = (title, minutesAgo, readMinutesAgo) =>
    Notification.collection.insertOne({
      companyId: c.company._id,
      userId: c.user._id,
      type: 'system',
      title,
      createdAt: new Date(Date.now() - minutesAgo * 60_000),
      ...(readMinutesAgo != null ? { readAt: new Date(Date.now() - readMinutesAgo * 60_000) } : {}),
    });
  const rows = [await make('Unread new', 1), await make('Unread old', 50), await make('Read first', 100, 30), await make('Read last', 10, 2)];
  ids = rows.map((r) => r.insertedId.toString());
});

describe('GET /notifications with unread and read filters', () => {
  it('returns everything by default, newest first', async () => {
    const res = await api('get', '/notifications', token);
    expect(res.body.data.map((n) => n.title)).toEqual(['Unread new', 'Read last', 'Unread old', 'Read first']);
  });

  it('unread=true returns only unread messages', async () => {
    const res = await api('get', '/notifications?unread=true', token);
    expect(res.body.data.map((n) => n.title)).toEqual(['Unread new', 'Unread old']);
    expect(res.body.data.every((n) => n.read === false)).toBe(true);
    expect(res.body.meta.total).toBe(2);
  });

  it('read=true returns only read messages, the most recently read first', async () => {
    const res = await api('get', '/notifications?read=true', token);
    expect(res.body.data.map((n) => n.title)).toEqual(['Read last', 'Read first']);
    expect(res.body.data.every((n) => n.read === true)).toBe(true);
    expect(res.body.meta.total).toBe(2);
  });

  it('asking for both returns the unread ones', async () => {
    const res = await api('get', '/notifications?unread=true&read=true', token);
    expect(res.body.data.map((n) => n.title)).toEqual(['Unread new', 'Unread old']);
  });

  it('a message leaves the unread list and joins the read list when it is marked read', async () => {
    expect((await api('post', `/notifications/${ids[0]}/read`, token)).status).toBe(200);
    expect((await api('get', '/notifications?unread=true', token)).body.data.map((n) => n.title)).toEqual(['Unread old']);
    expect((await api('get', '/notifications?read=true', token)).body.data.map((n) => n.title)).toEqual(['Unread new', 'Read last', 'Read first']);
    expect((await api('get', '/notifications/unread-count', token)).body.data.count).toBe(1);
  });

  it('read-all empties the unread list', async () => {
    await api('post', '/notifications/read-all', token);
    expect((await api('get', '/notifications?unread=true', token)).body.data).toEqual([]);
    expect((await api('get', '/notifications?read=true', token)).body.meta.total).toBe(4);
  });

  it('shows only your own notifications', async () => {
    const other = await createCompanyAdmin('notifReadOther');
    const t = await loginAs(app, other);
    expect((await api('get', '/notifications?read=true', t)).body.data).toEqual([]);
    expect((await api('get', '/notifications?unread=true', t)).body.data).toEqual([]);
  });
});
