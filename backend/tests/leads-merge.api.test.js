import mongoose from 'mongoose';
import request from 'supertest';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { Lead } from '../src/modules/leads/lead.model.js';
import { LeadActivity } from '../src/modules/leads/lead-activity.model.js';
import { LeadAssignment } from '../src/modules/leads/lead-assignment.model.js';
import { LeadMerge } from '../src/modules/leads/lead-merge.model.js';
import { Attachment } from '../src/modules/leads/attachment.model.js';
import { FollowUp } from '../src/modules/follow-ups/follow-up.model.js';
import { Communication } from '../src/modules/communications/communication.model.js';
import { SiteVisit } from '../src/modules/site-visits/site-visit.model.js';
import { CustomerProfile } from '../src/modules/bookings/customer-profile.model.js';
import { bearer, createCompanyAdmin, loginAs } from './helpers/factories.js';

const app = createApp();
const api = (method, path, token) => request(app)[method](`/api/v1${path}`).set(bearer(token));
const oid = (v) => new mongoose.Types.ObjectId(v);

let seq = 0;
const phone = () => `96${String(10000000 + (seq += 1)).padStart(8, '0')}`;

let a;
let token;
let sources;

const makeLead = async (over = {}) =>
  (await api('post', '/leads', token).send({ name: 'Merge Lead', phone: phone(), sourceId: sources[0].id, ...over })).body.data;

beforeAll(async () => {
  a = await createCompanyAdmin('mergeA');
  token = await loginAs(app, a);
  sources = (await api('get', '/settings/lookups', token)).body.data.sources;
});

describe('lead merge keeps all history (Part 07)', () => {
  it('moves follow-ups, messages, visits, documents, assignments and customer profiles to the surviving lead', async () => {
    const target = await makeLead({ name: 'Keeper' });
    const source = await makeLead({ name: 'Away', sourceId: sources[1].id, campaignName: 'Diwali Push' });
    const companyId = a.company._id;
    const leadId = oid(source.id);

    const due = new Date(Date.now() + 86400000);
    await FollowUp.create({ companyId, leadId, ownerId: a.user._id, title: 'Call back', dueAt: due });
    await Communication.create({ companyId, leadId, channel: 'whatsapp', direction: 'in', body: 'Hello', status: 'received' });
    await SiteVisit.create({ companyId, leadId, scheduledAt: due, status: 'scheduled', agentId: a.user._id, visitCode: `SV-${seq}`, createdBy: a.user._id });
    await Attachment.create({ companyId, leadId, fileName: 'id.pdf', originalName: 'id.pdf', mimeType: 'application/pdf', size: 10, storageKey: 'k', sha256: 'abc', uploadedBy: a.user._id });
    await LeadAssignment.create({ companyId, leadId, toUserId: a.user._id, kind: 'manual' });
    const profile = await CustomerProfile.create({ companyId, name: 'Away', phone: '+919000000000', phoneNormalized: '+919000000000', leadIds: [leadId] });

    const res = await api('post', `/leads/${target.id}/merge`, token).send({ sourceId: source.id, reason: 'Same buyer' });
    expect(res.status).toBe(200);

    const tid = oid(target.id);
    expect(await FollowUp.countDocuments({ leadId: tid })).toBe(1);
    expect(await FollowUp.countDocuments({ leadId })).toBe(0);
    expect(await Communication.countDocuments({ leadId: tid })).toBe(1);
    expect(await SiteVisit.countDocuments({ leadId: tid })).toBe(1);
    expect(await SiteVisit.countDocuments({ leadId })).toBe(0);
    expect(await Attachment.countDocuments({ leadId: tid })).toBe(1);
    expect(await Attachment.countDocuments({ leadId })).toBe(0);
    expect(await LeadAssignment.countDocuments({ leadId })).toBe(0);
    expect(await LeadAssignment.countDocuments({ leadId: tid, kind: 'manual' })).toBeGreaterThanOrEqual(1);
    const p = await CustomerProfile.findById(profile._id);
    expect(p.leadIds.map(String)).toEqual([target.id]);

    // The target's next follow-up reflects the moved task.
    expect((await Lead.findById(target.id)).nextFollowUpAt?.getTime()).toBe(due.getTime());

    // Source / campaign history is kept on the surviving lead.
    const stored = await Lead.findById(target.id);
    expect(stored.sourceHistory).toHaveLength(1);
    expect(stored.sourceHistory[0]).toMatchObject({ leadCode: source.leadCode, campaignName: 'Diwali Push' });
    expect(stored.sourceHistory[0].sourceId.toString()).toBe(sources[1].id);

    // Merge history is recorded and listable.
    const history = await api('get', `/leads/${target.id}/merges`, token);
    expect(history.status).toBe(200);
    expect(history.body.data[0]).toMatchObject({ sourceLeadCode: source.leadCode, reason: 'Same buyer', mergedByName: 'Test Admin' });
    expect(history.body.data[0].moved).toMatchObject({ followUps: 1, communications: 1, customerProfiles: 1 });
  });

  it('undoes everything and releases the source when a step fails', async () => {
    const target = await makeLead({ name: 'Safe Keeper' });
    const source = await makeLead({ name: 'Safe Away' });
    const leadId = oid(source.id);
    await FollowUp.create({ companyId: a.company._id, leadId, ownerId: a.user._id, title: 'Stay put', dueAt: new Date() });
    await Communication.create({ companyId: a.company._id, leadId, channel: 'email', direction: 'in', body: 'Hi', status: 'received' });

    const spy = vi.spyOn(LeadMerge, 'create').mockRejectedValueOnce(new Error('disk full'));
    const res = await api('post', `/leads/${target.id}/merge`, token).send({ sourceId: source.id });
    spy.mockRestore();
    expect(res.status).toBeGreaterThanOrEqual(500);

    expect(await FollowUp.countDocuments({ leadId })).toBe(1);
    expect(await Communication.countDocuments({ leadId })).toBe(1);
    const stored = await Lead.findById(source.id);
    expect(stored.mergedAt).toBeFalsy();
    expect(stored.mergedInto).toBeFalsy();
    expect(await LeadMerge.countDocuments({ sourceId: leadId })).toBe(0);

    // A retry now succeeds.
    const retry = await api('post', `/leads/${target.id}/merge`, token).send({ sourceId: source.id });
    expect(retry.status).toBe(200);
    expect(await LeadActivity.countDocuments({ leadId: oid(target.id), type: 'merged' })).toBe(1);
  });
});
