// Live updates for conversations: the server pushes `communication:changed` to the company's open screens.
import { createHmac } from 'node:crypto';
import http from 'node:http';
import { io as connect } from 'socket.io-client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { Communication } from '../src/modules/communications/communication.model.js';
import { WebhookEvent } from '../src/modules/integrations/webhook-event.model.js';
import { closeRealtime, initRealtime } from '../src/realtime/index.js';
import { createCompanyAdmin, createLimitedUser, loginAs } from './helpers/factories.js';
import { apiFor, phoneNumbers, postWhatsapp } from './helpers/comms.js';

const app = createApp();
const api = apiFor(app);
const SECRET = 'rt-app-secret';
const AGENT = ['lead:view', 'lead:create', 'lead:update', 'communication:view', 'communication:send', 'notification:view'];

let server;
let url;
let a;
let b;
let tokenA;
let tokenB;
let sourceA;
let hookPath;
const sockets = [];
let seq = 0;
const phone = phoneNumbers();

const sign = (raw) => `sha256=${createHmac('sha256', SECRET).update(raw).digest('hex')}`;
const post = (payload) => postWhatsapp(app, hookPath, SECRET, payload);
const inbound = (from, text, id) => ({ entry: [{ changes: [{ field: 'messages', value: { messages: [{ id, from, type: 'text', text: { body: text } }] } }] }] });

const open = (token) =>
  new Promise((resolve, reject) => {
    const s = connect(url, { auth: { token }, transports: ['websocket'], reconnection: false });
    sockets.push(s);
    s.on('connect', () => resolve(s));
    s.on('connect_error', reject);
  });
/** Resolves with the next event of that name, or null if none arrives within `ms` (used to prove something did NOT happen). */
const next = (socket, event, ms = 2000) =>
  new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    socket.once(event, (payload) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });
const makeLead = async (token, over = {}) => (await api('post', '/leads', token).send({ name: 'Live Lead', phone: `+${phone()}`, sourceId: sourceA, ...over })).body.data;

beforeAll(async () => {
  await WebhookEvent.init();
  await Communication.init();
  server = http.createServer(app);
  initRealtime(server);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  url = `http://127.0.0.1:${server.address().port}`;
  a = await createCompanyAdmin('rtcA');
  b = await createCompanyAdmin('rtcB');
  tokenA = await loginAs(app, a);
  tokenB = await loginAs(app, b);
  sourceA = (await api('get', '/settings/lookups', tokenA)).body.data.sources[0].id;
  await api('get', '/settings/lookups', tokenB);
  await api('put', '/integrations/whatsapp', tokenA).send({ mode: 'simulated', credentials: { appSecret: SECRET } });
  const res = await api('post', '/integrations/whatsapp/test', tokenA);
  expect(res.body.data.status).toBe('connected');
  hookPath = res.body.data.webhookPath;
});

afterAll(async () => {
  sockets.forEach((s) => s.close());
  await closeRealtime();
  await new Promise((resolve) => server.close(resolve));
});

describe('conversation live updates', () => {
  it('pushes "received" to the company when a customer replies, and not to other companies', async () => {
    const mine = await open(tokenA);
    const other = await open(tokenB);
    const lead = await makeLead(tokenA);
    const got = next(mine, 'communication:changed');
    const leaked = next(other, 'communication:changed', 600);
    const num = phone();
    await post(inbound(num, 'Is it available?', 'wamid.rt1')); // new number -> creates its own lead
    const event = await got;
    expect(event).toMatchObject({ kind: 'received' });
    expect(event.leadId).toMatch(/^[a-f0-9]{24}$/);
    expect(await leaked).toBeNull();
    expect(lead.id).toBeDefined();
  });

  it('never puts the message text in the event', async () => {
    const mine = await open(tokenA);
    const lead = await makeLead(tokenA);
    const got = next(mine, 'communication:changed');
    await post(inbound(lead.phone.replace('+', ''), 'my secret budget is 5 crore', 'wamid.rt2'));
    const event = await got;
    expect(JSON.stringify(event)).not.toContain('budget');
    expect(Object.keys(event).sort()).toEqual(['kind', 'leadId']);
    expect(event.leadId).toBe(lead.id);
  });

  it('pushes "sent" when a CRM user sends a message (so other tabs and colleagues see it)', async () => {
    const watcher = await open(tokenA);
    const lead = await makeLead(tokenA);
    const got = next(watcher, 'communication:changed');
    const res = await api('post', `/communications/leads/${lead.id}/send`, tokenA).send({ channel: 'whatsapp', text: 'Hello from the CRM' });
    expect(res.status).toBe(201);
    expect(await got).toEqual({ leadId: lead.id, kind: 'sent' });
  });

  it('pushes "status" when a delivery report moves a message forward, and stays quiet when it does not', async () => {
    const watcher = await open(tokenA);
    const lead = await makeLead(tokenA);
    // A simulated send has no provider id (nothing was sent), so a message the provider accepted is created directly.
    const stored = await Communication.create({ companyId: a.company._id, leadId: lead.id, channel: 'whatsapp', direction: 'out', body: 'Track me', status: 'sent', providerMessageId: 'wamid.track1' });
    const report = (status) => ({ entry: [{ changes: [{ field: 'messages', value: { statuses: [{ id: stored.providerMessageId, status }] } }] }] });

    const got = next(watcher, 'communication:changed');
    await post(report('delivered'));
    expect(await got).toEqual({ leadId: lead.id, kind: 'status' });

    const quiet = next(watcher, 'communication:changed', 600);
    await post(report('sent')); // older than "delivered": ignored, so nothing to announce
    expect(await quiet).toBeNull();
  });

  it('pushes "read" when someone opens the conversation, only if there was something unread', async () => {
    const watcher = await open(tokenA);
    const lead = await makeLead(tokenA);
    await post(inbound(lead.phone.replace('+', ''), 'unread one', 'wamid.rt3'));
    const got = next(watcher, 'communication:changed');
    await api('post', `/communications/leads/${lead.id}/read`, tokenA);
    expect(await got).toEqual({ leadId: lead.id, kind: 'read' });

    const quiet = next(watcher, 'communication:changed', 600);
    await api('post', `/communications/leads/${lead.id}/read`, tokenA); // nothing left to mark
    expect(await quiet).toBeNull();
  });

  it('does not announce a duplicate delivery of the same message twice', async () => {
    const watcher = await open(tokenA);
    const lead = await makeLead(tokenA);
    const payload = inbound(lead.phone.replace('+', ''), 'once only', 'wamid.rt4');
    const first = next(watcher, 'communication:changed');
    await post(payload);
    expect(await first).toMatchObject({ kind: 'received' });
    const again = next(watcher, 'communication:changed', 600);
    await post(payload);
    expect(await again).toBeNull();
  });
});

describe('who is told about a reply', () => {
  it('the owner gets a notification pushed live', async () => {
    const agent = await createLimitedUser(a.company, AGENT, 'rtowner');
    const tAgent = await loginAs(app, agent);
    const socket = await open(tAgent);
    const lead = await makeLead(tAgent);
    const got = next(socket, 'notification');
    await post(inbound(lead.phone.replace('+', ''), 'hello owner', 'wamid.rt5'));
    expect(await got).toMatchObject({ type: 'message_received', title: expect.stringContaining('Live Lead') });
  });

  it('a lead nobody owns notifies the people who can assign it (and not agents who cannot)', async () => {
    const outsider = await createLimitedUser(a.company, AGENT, 'rtoutsider');
    const tOutsider = await loginAs(app, outsider);
    const adminSocket = await open(tokenA);
    const outsiderSocket = await open(tOutsider);
    const got = next(adminSocket, 'notification');
    const leaked = next(outsiderSocket, 'notification', 600);
    const num = phone();
    await post(inbound(num, 'Anyone there?', 'wamid.rt6')); // unknown number: an unassigned lead is created
    expect(await got).toMatchObject({ type: 'message_received' });
    expect(await leaked).toBeNull();
    const list = (await api('get', '/notifications', tokenA)).body.data;
    expect(list.some((n) => n.type === 'message_received')).toBe(true);
  });
});
