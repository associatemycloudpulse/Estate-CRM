// New-lead workflow: lead temperature, standard sources and their details, acquisition campaigns, and team / agent
// assignment rules, all enforced by the API (not just the form).
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { Lead } from '../src/modules/leads/lead.model.js';
import { LeadActivity } from '../src/modules/leads/lead-activity.model.js';
import { Team } from '../src/modules/teams/team.model.js';
import { User } from '../src/modules/users/user.model.js';
import { Notification } from '../src/modules/notifications/notification.model.js';
import { bearer, createCompanyAdmin, createLimitedUser, loginAs } from './helpers/factories.js';

const app = createApp();
const api = (method, path, token) => request(app)[method](`/api/v1${path}`).set(bearer(token));
const HANDLER = ['lead:view', 'lead:create', 'lead:update'];

let a;
let b;
let tokenA;
let sources; // key -> id (company A)
let phoneSeq = 0;
const phone = () => `97${String(10000000 + (phoneSeq += 1)).padStart(8, '0')}`;
const body = (over = {}) => ({ name: 'New Customer', phone: phone(), sourceId: sources.website, ...over });
const create = (over, token = tokenA) => api('post', '/leads', token).send(body(over));

let pune;
let delhi;
let inactiveTeam;
let rahul; // handler in Pune
let priya; // handler in Delhi
let offline; // handler in Pune, marked unavailable
let noTeam; // handler without a team
let viewer; // cannot handle leads
let gone; // inactive handler

beforeAll(async () => {
  a = await createCompanyAdmin('leadCreateA');
  b = await createCompanyAdmin('leadCreateB');
  tokenA = await loginAs(app, a);
  const lookups = (await api('get', '/settings/lookups', tokenA)).body.data;
  sources = Object.fromEntries(lookups.sources.map((s) => [s.key, s.id]));
  pune = await Team.create({ companyId: a.company._id, name: 'Pune Team' });
  delhi = await Team.create({ companyId: a.company._id, name: 'Delhi Team' });
  inactiveTeam = await Team.create({ companyId: a.company._id, name: 'Closed Team', status: 'inactive' });
  rahul = await createLimitedUser(a.company, HANDLER, 'lcRahul', { dataScope: 'company', teamId: pune._id });
  priya = await createLimitedUser(a.company, HANDLER, 'lcPriya', { dataScope: 'company', teamId: delhi._id });
  offline = await createLimitedUser(a.company, HANDLER, 'lcOffline', { dataScope: 'company', teamId: pune._id });
  await User.updateOne({ _id: offline.user._id }, { 'assignment.available': false });
  noTeam = await createLimitedUser(a.company, HANDLER, 'lcNoTeam', { dataScope: 'company' });
  viewer = await createLimitedUser(a.company, ['lead:view'], 'lcViewer', { dataScope: 'company', teamId: pune._id });
  gone = await createLimitedUser(a.company, HANDLER, 'lcGone', { dataScope: 'company', teamId: pune._id });
  await User.updateOne({ _id: gone.user._id }, { status: 'inactive' });
});

describe('lead temperature', () => {
  it('defaults to not_assessed and accepts hot / warm / cold', async () => {
    expect((await create()).body.data.priority).toBe('not_assessed');
    for (const priority of ['hot', 'warm', 'cold', 'not_assessed']) expect((await create({ priority })).body.data.priority).toBe(priority);
    expect((await create({ priority: 'lukewarm' })).status).toBe(422);
  });

  it('can be filtered and changed to not_assessed', async () => {
    const lead = (await create({ priority: 'hot' })).body.data;
    expect((await api('patch', `/leads/${lead.id}`, tokenA).send({ priority: 'not_assessed' })).body.data.priority).toBe('not_assessed');
    const list = await api('get', '/leads?priority=not_assessed&limit=100', tokenA);
    expect(list.body.data.some((l) => l.id === lead.id)).toBe(true);
  });
});

describe('telling the chosen agent', () => {
  const told = (leadId) => Notification.find({ 'link.id': leadId, type: 'lead_assigned' }).lean();

  it('notifies the agent picked on the form, once', async () => {
    const lead = (await create({ ownerId: rahul.user._id.toString() })).body.data;
    const notices = await told(lead.id);
    expect(notices).toHaveLength(1);
    expect(String(notices[0].userId)).toBe(String(rahul.user._id));
    expect(notices[0].title).toBe('New lead assigned: New Customer');
  });

  it('does not notify people about a lead they keep themselves', async () => {
    const lead = (await create({ ownerId: a.user._id.toString() })).body.data;
    expect(await told(lead.id)).toHaveLength(0);
  });
});

describe('standard sources and source details', () => {
  it('offers only WhatsApp and Email, and keeps the other sources for integrations and history', async () => {
    const lookups = (await api('get', '/settings/lookups', tokenA)).body.data;
    const standard = lookups.sources.filter((s) => s.standard).map((s) => s.key).sort();
    expect(standard).toEqual(['email', 'whatsapp']); // the only sources offered for a new lead
    for (const key of ['facebook', 'meta_ads', 'website']) expect(lookups.sources.find((s) => s.key === key).standard).toBe(false); // kept for integrations and historical leads
    expect(lookups.sources.find((s) => s.key === 'meta_ads')).toMatchObject({ platforms: ['facebook', 'instagram'] });
    expect(lookups.sources.find((s) => s.key === 'referral').detail.label).toMatch(/referrer/i);
  });

  it('stores the Meta Ads platform separately and refuses it for other sources', async () => {
    const ok = await create({ sourceId: sources.meta_ads, sourcePlatform: 'instagram' });
    expect(ok.status).toBe(201);
    expect(ok.body.data).toMatchObject({ sourceKey: 'meta_ads', sourcePlatform: 'instagram' });
    const bad = await create({ sourceId: sources.website, sourcePlatform: 'facebook' });
    expect(bad.status).toBe(422);
    expect(bad.body.details[0].path).toBe('sourcePlatform');
    expect((await create({ sourceId: sources.meta_ads, sourcePlatform: 'tiktok' })).status).toBe(422);
  });

  it('keeps a source detail such as the email campaign', async () => {
    expect((await create({ sourceId: sources.email, sourceDetail: 'Diwali mailer' })).body.data.sourceDetail).toBe('Diwali mailer');
  });
});

describe('lead campaigns', () => {
  let meta;
  let google;
  let tokenAgent;

  beforeAll(async () => {
    tokenAgent = await loginAs(app, rahul);
  });

  it('creates, validates and lists acquisition campaigns, filtered by source', async () => {
    meta = await api('post', '/lead-campaigns', tokenA).send({ name: 'Diwali Launch', sourceId: sources.whatsapp });
    expect(meta.status).toBe(201);
    expect(meta.body.data).toMatchObject({ name: 'Diwali Launch', sourceKey: 'whatsapp', status: 'active' });
    google = (await api('post', '/lead-campaigns', tokenA).send({ name: 'Newsletter', sourceId: sources.email })).body.data;
    expect((await api('post', '/lead-campaigns', tokenA).send({ name: 'Diwali Launch', sourceId: sources.whatsapp })).status).toBe(422); // duplicate name
    expect((await api('post', '/lead-campaigns', tokenA).send({ name: 'Bad Platform', sourceId: sources.email, platform: 'facebook' })).status).toBe(422);
    expect((await api('post', '/lead-campaigns', tokenA).send({ name: 'Backwards', sourceId: sources.email, startDate: '2026-12-02', endDate: '2026-12-01' })).status).toBe(422);
    // Campaigns run on WhatsApp or Email only.
    for (const key of ['meta_ads', 'google_ads', 'website']) {
      const refused = await api('post', '/lead-campaigns', tokenA).send({ name: `Ads ${key}`, sourceId: sources[key] });
      expect(refused.status).toBe(422);
      expect(refused.body.details[0].path).toBe('sourceId');
    }
    const onlyWhatsapp = await api('get', `/lead-campaigns?sourceId=${sources.whatsapp}`, tokenA);
    expect(onlyWhatsapp.body.data.map((c) => c.name)).toEqual(['Diwali Launch']);
    expect((await api('get', '/lead-campaigns', tokenA)).body.data).toHaveLength(2);
  });

  it('lets handlers read them but only campaign managers change them', async () => {
    expect((await api('get', '/lead-campaigns', tokenAgent)).status).toBe(200);
    expect((await api('post', '/lead-campaigns', tokenAgent).send({ name: 'Sneaky', sourceId: sources.whatsapp })).status).toBe(403);
    expect((await api('patch', `/lead-campaigns/${meta.body.data.id}`, tokenAgent).send({ status: 'ended' })).status).toBe(403);
    const other = await loginAs(app, b);
    expect((await api('get', '/lead-campaigns', other)).body.data).toEqual([]); // another company sees none
  });

  it('attributes a lead to a campaign of the same source, optionally', async () => {
    expect((await create()).body.data.campaignId).toBeNull(); // campaign stays optional
    const lead = (await create({ sourceId: sources.whatsapp, campaignId: meta.body.data.id })).body.data;
    expect(lead).toMatchObject({ campaignId: meta.body.data.id, campaignName: 'Diwali Launch' });
    const mismatch = await create({ sourceId: sources.email, campaignId: meta.body.data.id });
    expect(mismatch.status).toBe(422);
    expect(mismatch.body.details[0].path).toBe('campaignId');
    expect((await create({ sourceId: sources.whatsapp, campaignId: '64b000000000000000000009' })).status).toBe(422);
  });

  it('refuses an ended campaign for new leads, and still lists it', async () => {
    expect((await api('patch', `/lead-campaigns/${google.id}`, tokenA).send({ status: 'ended' })).body.data.status).toBe('ended');
    expect((await create({ sourceId: sources.email, campaignId: google.id })).status).toBe(422);
    expect((await api('get', `/lead-campaigns?status=ended`, tokenA)).body.data).toHaveLength(1);
  });

  it('does not touch the WhatsApp / email broadcast campaigns', async () => {
    expect((await api('get', '/campaigns', tokenA)).body.data ?? []).toEqual([]);
  });
});

describe('assignment options', () => {
  it('lists active teams and only people who can handle leads, with their team and availability', async () => {
    const res = await api('get', '/leads/assignment-options', tokenA);
    expect(res.status).toBe(200);
    expect(res.body.data.teams.map((t) => t.name)).toEqual(['Delhi Team', 'Pune Team']); // the inactive team is left out
    const byName = Object.fromEntries(res.body.data.agents.map((x) => [x.name, x]));
    expect(byName['User lcRahul']).toMatchObject({ teamName: 'Pune Team', designation: 'Role lcRahul', available: true });
    expect(byName['User lcOffline'].available).toBe(false); // offline people are still offered
    expect(byName['User lcNoTeam'].teamId).toBeNull();
    expect(byName['User lcViewer']).toBeUndefined(); // no lead:update
    expect(byName['User lcGone']).toBeUndefined(); // inactive
    expect(res.body.data.agents.some((x) => x.id === a.user._id.toString())).toBe(false); // the Admin is not a default choice
  });

  it('needs lead:assign', async () => {
    expect((await api('get', '/leads/assignment-options', await loginAs(app, rahul))).status).toBe(403);
  });
});

describe('assigning a new lead', () => {
  it('assigns an eligible agent and fills in their team', async () => {
    const res = await create({ ownerId: rahul.user._id.toString() });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ ownerId: rahul.user._id.toString(), teamId: pune._id.toString(), teamName: 'Pune Team', assignedById: a.user._id.toString() });
    expect(res.body.data.assignedAt).toBeTruthy();
  });

  it('accepts an agent together with their own team, and rejects another team', async () => {
    expect((await create({ ownerId: rahul.user._id.toString(), teamId: pune._id.toString() })).status).toBe(201);
    const wrong = await create({ ownerId: rahul.user._id.toString(), teamId: delhi._id.toString() });
    expect(wrong.status).toBe(422);
    expect(wrong.body.details[0].path).toBe('teamId');
    expect((await create({ ownerId: noTeam.user._id.toString(), teamId: pune._id.toString() })).status).toBe(422);
  });

  it('keeps a team-only lead in the team queue, with no owner', async () => {
    const res = await create({ teamId: delhi._id.toString() });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ ownerId: null, teamId: delhi._id.toString() });
    expect(await LeadActivity.countDocuments({ leadId: res.body.data.id, type: 'assigned', summary: /Delhi Team team queue/ })).toBe(1);
    const queue = await api('get', `/leads?unassigned=true&teamId=${delhi._id}`, tokenA);
    expect(queue.body.data.some((l) => l.id === res.body.data.id)).toBe(true);
  });

  it('leaves a lead with neither team nor agent in the general unassigned queue', async () => {
    const res = await create();
    expect(res.body.data).toMatchObject({ ownerId: null, teamId: null });
  });

  it('refuses inactive people, people who cannot handle leads, and inactive teams', async () => {
    for (const person of [gone, viewer]) {
      const res = await create({ ownerId: person.user._id.toString() });
      expect(res.status).toBe(422);
      expect(res.body.details[0].path).toBe('ownerId');
    }
    const team = await create({ teamId: inactiveTeam._id.toString() });
    expect(team.status).toBe(422);
    expect(team.body.details[0].path).toBe('teamId');
    expect((await create({ ownerId: priya.user._id.toString() })).status).toBe(201);
  });

  it('does not exclude someone just because they are offline', async () => {
    expect((await create({ ownerId: offline.user._id.toString() })).status).toBe(201);
  });

  it('refuses a direct API call to assign by someone without lead:assign', async () => {
    const agentToken = await loginAs(app, rahul);
    for (const over of [{ ownerId: priya.user._id.toString() }, { teamId: delhi._id.toString() }]) {
      const res = await create(over, agentToken);
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('FORBIDDEN');
    }
    const own = await create({}, agentToken);
    expect(own.body.data.ownerId).toBe(rahul.user._id.toString()); // an agent keeps the leads they create
  });
});

describe('assignment history of a new lead', () => {
  const history = async (id) => (await api('get', `/leads/${id}/assignments`, tokenA)).body.data;

  it('records the agent chosen on the form as the first entry', async () => {
    const lead = (await create({ ownerId: rahul.user._id.toString() })).body.data;
    const rows = await history(lead.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ from: null, to: rahul.user.name, by: a.user.name, kind: 'manual' });
  });

  it('keeps the first entry when the lead is reassigned later', async () => {
    const lead = (await create({ ownerId: rahul.user._id.toString() })).body.data;
    await api('post', `/leads/${lead.id}/assign`, tokenA).send({ ownerId: priya.user._id.toString() });
    expect((await history(lead.id)).map((r) => [r.from, r.to])).toEqual([[rahul.user.name, priya.user.name], [null, rahul.user.name]]);
  });

  it('records an agent who keeps the lead they created', async () => {
    const token = await loginAs(app, noTeam);
    const lead = (await create({}, token)).body.data;
    expect(await history(lead.id)).toMatchObject([{ to: noTeam.user.name, by: noTeam.user.name }]);
  });

  it('records nothing while the lead has no owner', async () => {
    const lead = (await create({ teamId: pune._id.toString() })).body.data;
    expect(await history(lead.id)).toEqual([]);
  });
});

describe('automatic server-side values', () => {
  it('starts every lead in the first open stage and ignores a client-sent stage', async () => {
    const res = await create({ stageKey: 'negotiation' });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ stageKey: 'new', stageCategory: 'open' });
  });

  it('records the signed-in user as creator and ignores a client-sent creator', async () => {
    const res = await create({ createdBy: priya.user._id.toString(), createdVia: 'api' });
    const lead = await Lead.findById(res.body.data.id);
    expect(lead.createdBy.toString()).toBe(a.user._id.toString());
    expect(lead.createdVia).toBe('manual');
    expect(lead.createdAt).toBeInstanceOf(Date);
  });

  it('saves the initial internal note on the timeline with its author', async () => {
    const res = await create({ notes: 'Prefers a call after 6pm' });
    const note = await LeadActivity.findOne({ leadId: res.body.data.id, type: 'note' });
    expect(note).toMatchObject({ summary: 'Prefers a call after 6pm', visibility: 'team' });
    expect(note.actorId.toString()).toBe(a.user._id.toString());
    expect(note.createdAt).toBeInstanceOf(Date);
  });

  it('removes duplicate tags, ignoring case', async () => {
    const res = await create({ tags: ['VIP', 'vip', 'Investor', 'VIP'] });
    expect(res.body.data.tags).toEqual(['VIP', 'Investor']);
  });
});
