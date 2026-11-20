import mongoose from 'mongoose';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { Lead } from '../src/modules/leads/lead.model.js';
import { bearer, createCompanyAdmin, createLimitedUser, loginAs } from './helpers/factories.js';

const app = createApp();
const api = (method, path, token) => request(app)[method](`/api/v1${path}`).set(bearer(token));

// Report range R is 10-14 March 2020 (5 days); the previous equal range is 5-9 March.
const R = 'period=custom&from=2020-03-10&to=2020-03-14';
const at = (day) => new Date(`2020-03-${String(day).padStart(2, '0')}T12:00:00Z`);

let c;
let other;
let token;
let otherToken;
let sources;
let seq = 0;
const phone = () => `97${String(40000000 + (seq += 1)).padStart(8, '0')}`;

async function lead(body, createdAt, extra = {}) {
  const res = await api('post', '/leads', token).send({ name: 'Spend Lead', phone: phone(), ...body });
  expect(res.status).toBe(201);
  await Lead.collection.updateOne({ _id: new mongoose.Types.ObjectId(res.body.data.id) }, { $set: { createdAt, ...extra } });
}

const spend = (over = {}) => ({ sourceId: sources[0], campaign: '', startDay: '2020-03-01', endDay: '2020-03-30', amountMinor: 3_000_000, ...over });

beforeAll(async () => {
  c = await createCompanyAdmin('adSpend');
  other = await createCompanyAdmin('adSpendB');
  token = await loginAs(app, c);
  otherToken = await loginAs(app, other);
  sources = (await api('get', '/settings/lookups', token)).body.data.sources.map((s) => s.id);

  // Source 0: three leads in the range, two of them from the "Diwali" campaign. Source 1: two leads, no spend.
  await lead({ sourceId: sources[0] }, at(10), { campaignName: 'Diwali' });
  await lead({ sourceId: sources[0] }, at(11), { campaignName: 'Diwali' });
  await lead({ sourceId: sources[0] }, at(12));
  await lead({ sourceId: sources[1] }, at(11));
  await lead({ sourceId: sources[1] }, at(13));
});

describe('recording ad spend', () => {
  it('creates, lists and edits an entry, and spreads it over its days', async () => {
    const created = await api('post', '/ad-spend', token).send(spend());
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({ sourceId: sources[0], campaign: null, startDay: '2020-03-01', endDay: '2020-03-30', days: 30, amountMinor: 3_000_000, perDayMinor: 100_000 });
    const list = await api('get', '/ad-spend', token);
    expect(list.body.data).toHaveLength(1);
    expect(list.body.meta.totalAmountMinor).toBe(3_000_000);
    const edited = await api('patch', `/ad-spend/${created.body.data.id}`, token).send({ amountMinor: 3_300_000, notes: 'Includes agency fee' });
    expect(edited.status).toBe(200);
    expect(edited.body.data).toMatchObject({ amountMinor: 3_300_000, notes: 'Includes agency fee' });
    await api('patch', `/ad-spend/${created.body.data.id}`, token).send({ amountMinor: 3_000_000 });
  });

  it('rejects an end before the start, zero or silly amounts, an unknown source and too long a span', async () => {
    expect((await api('post', '/ad-spend', token).send(spend({ startDay: '2020-04-02', endDay: '2020-04-01' }))).status).toBe(422);
    expect((await api('post', '/ad-spend', token).send(spend({ amountMinor: 0, startDay: '2021-01-01', endDay: '2021-01-02' }))).status).toBe(422);
    expect((await api('post', '/ad-spend', token).send(spend({ amountMinor: 500_000_000_000, startDay: '2021-01-01', endDay: '2021-01-02' }))).status).toBe(422);
    expect((await api('post', '/ad-spend', token).send(spend({ startDay: '2020-02-31', endDay: '2020-03-02' }))).status).toBe(422); // not a real date
    expect((await api('post', '/ad-spend', token).send(spend({ startDay: '2021-01-01', endDay: '2022-06-01' }))).status).toBe(422); // over a year
    const wrongSource = await api('post', '/ad-spend', token).send(spend({ sourceId: new mongoose.Types.ObjectId().toString(), startDay: '2021-01-01', endDay: '2021-01-02' }));
    expect(wrongSource.status).toBe(422);
  });

  it('refuses an entry that overlaps another for the same source and campaign (a day would be counted twice)', async () => {
    const clash = await api('post', '/ad-spend', token).send(spend({ startDay: '2020-03-20', endDay: '2020-04-05' }));
    expect(clash.status).toBe(409);
    expect(clash.body.code).toBe('SPEND_OVERLAP');
    // A different campaign on the same days is a different line of spend, and is allowed.
    expect((await api('post', '/ad-spend', token).send(spend({ campaign: 'Diwali', startDay: '2020-03-01', endDay: '2020-03-10', amountMinor: 1_000_000 }))).status).toBe(201);
    // Editing a campaign entry onto days taken by another entry of the same campaign is refused as well.
    const second = await api('post', '/ad-spend', token).send(spend({ campaign: 'Diwali', startDay: '2020-04-01', endDay: '2020-04-05', amountMinor: 100_000 }));
    expect((await api('patch', `/ad-spend/${second.body.data.id}`, token).send({ startDay: '2020-03-05' })).status).toBe(409);
    await api('delete', `/ad-spend/${second.body.data.id}`, token);
  });

  it('needs adspend:manage to change spend and report:view to read it, and never crosses companies', async () => {
    const viewer = await createLimitedUser(c.company, ['report:view'], 'spendViewer', { dataScope: 'company' });
    const t = await loginAs(app, viewer);
    expect((await api('get', '/ad-spend', t)).status).toBe(200);
    expect((await api('post', '/ad-spend', t).send(spend({ startDay: '2022-01-01', endDay: '2022-01-02' }))).status).toBe(403);
    const nothing = await createLimitedUser(c.company, ['lead:view'], 'spendNone', { dataScope: 'company' });
    expect((await api('get', '/ad-spend', await loginAs(app, nothing))).status).toBe(403);
    expect((await api('get', '/ad-spend', otherToken)).body.data).toEqual([]);
    const mine = (await api('get', '/ad-spend', token)).body.data[0];
    expect((await api('patch', `/ad-spend/${mine.id}`, otherToken).send({ amountMinor: 1 })).status).toBe(404);
    expect((await api('delete', `/ad-spend/${mine.id}`, otherToken)).status).toBe(404);
  });

  it('offers the campaign names leads are tagged with, and writes changes to the audit log', async () => {
    const names = (await api('get', '/ad-spend/campaigns', token)).body.data;
    expect(names).toEqual([{ name: 'Diwali', leads: 2 }]);
    const log = await api('get', '/audit-logs?action=adspend.create', token);
    expect(log.body.data.length).toBeGreaterThanOrEqual(2);
  });
});

describe('cost per lead in the marketing report', () => {
  it('gives each source and campaign its share of the spend that falls inside the period', async () => {
    // Source entry: 3 000 000 over 30 days = 100 000 a day -> 5 days of the range = 500 000.
    // Campaign entry: 1 000 000 over 1-10 March -> only the 10th is inside the range = 100 000.
    const r = (await api('get', `/reports/marketing?${R}`, token)).body.data;
    const s0 = r.bySource.find((s) => s.leads === 3);
    const s1 = r.bySource.find((s) => s.leads === 2);
    expect(s0).toMatchObject({ spendMinor: 600_000, costPerLeadMinor: 200_000 }); // both entries belong to this source
    expect(s1).toMatchObject({ spendMinor: null, costPerLeadMinor: null, costPerBookingMinor: null }); // nothing recorded: not 0
    const diwali = r.campaigns.data.find((x) => x.name === 'Diwali');
    expect(diwali).toMatchObject({ leads: 2, spendMinor: 100_000, costPerLeadMinor: 50_000 });
  });

  it('totals the spend, compares it with the previous range and divides only by leads from funded sources', async () => {
    const r = (await api('get', `/reports/marketing?${R}`, token)).body.data;
    expect(r.spend.available).toBe(true);
    expect(r.spend.totalMinor).toMatchObject({ value: 600_000, previous: 1_000_000, direction: 'down' }); // 5-9 March: 500 000 + 500 000
    expect(r.spend.costPerLeadMinor).toBe(200_000); // 600 000 / the 3 leads of the funded source, not all 5 leads
    expect(r.spend.note).toMatch(/spread evenly/);
  });

  it('says spend does not apply when the report is narrowed by agent, team or project, instead of showing a wrong number', async () => {
    const r = (await api('get', `/reports/marketing?${R}&teamId=${new mongoose.Types.ObjectId()}`, token)).body.data;
    expect(r.spend.available).toBe(false);
    expect(r.spend.note).toMatch(/cannot be split/);
    expect(r.bySource.every((s) => s.spendMinor === null)).toBe(true);
  });

  it('narrows spend with the source and campaign filters', async () => {
    const bySource = (await api('get', `/reports/marketing?${R}&sourceId=${sources[1]}`, token)).body.data;
    expect(bySource.spend.available).toBe(false); // source 1 has no spend
    expect(bySource.spend.note).toMatch(/No ad spend is recorded/);
    const byCampaign = (await api('get', `/reports/marketing?${R}&campaign=Diwali`, token)).body.data;
    expect(byCampaign.spend.totalMinor.value).toBe(100_000);
  });

  it('shows nothing for a period with no spend and for another company', async () => {
    const empty = (await api('get', '/reports/marketing?period=custom&from=2019-01-01&to=2019-01-31', token)).body.data;
    expect(empty.spend.available).toBe(false);
    const theirs = (await api('get', `/reports/marketing?${R}`, otherToken)).body.data;
    expect(theirs.spend.totalMinor.value).toBe(0);
  });

  it('puts spend and cost per lead into the export, and "Not recorded" where there is none', async () => {
    const csv = await api('get', `/reports/export?report=marketing&format=csv&${R}`, token);
    expect(csv.status).toBe(200);
    expect(csv.text).toContain('Ad spend,Cost per lead,Cost per booking');
    expect(csv.text).toContain('6000,2000'); // 600 000 paise = 6 000 and 2 000 per lead
    expect(csv.text).toContain('Not recorded');
  });

  it('deletes an entry and the report follows', async () => {
    const list = (await api('get', '/ad-spend?campaign=Diwali', token)).body.data;
    expect((await api('delete', `/ad-spend/${list[0].id}`, token)).status).toBe(204);
    const r = (await api('get', `/reports/marketing?${R}`, token)).body.data;
    expect(r.bySource.find((s) => s.leads === 3).spendMinor).toBe(500_000);
    expect(r.campaigns.data.find((x) => x.name === 'Diwali').spendMinor).toBeNull();
  });
});
