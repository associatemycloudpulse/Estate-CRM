// Adds (or removes) mock leads so every pipeline stage has 5 of them, for the Pipeline screen and the reports.
//   node src/scripts/demo-pipeline.js        top every active stage up to 5 demo leads
//   node src/scripts/demo-pipeline.js clear  remove the demo leads again
// Every lead it creates carries the tag "demo-pipeline" and a phone number starting +9199990; "clear" only touches those.
// The leads are mock data written straight to the database: a "Won" demo lead has no booking behind it, and nothing
// was sent to anyone. Owners are active agents, telecallers and managers (never the Super Admin).
import { env } from '../config/env.js';
import { connectDb, disconnectDb } from '../db/index.js';
import { nextSequence } from '../db/counter.model.js';
import { Company } from '../modules/companies/company.model.js';
import { Lead } from '../modules/leads/lead.model.js';
import { LeadActivity } from '../modules/leads/lead-activity.model.js';
import { recordStageChange } from '../modules/leads/lead-stage-history.service.js';
import { Role } from '../modules/roles/role.model.js';
import { LeadSource } from '../modules/settings/lead-source.model.js';
import { getSettingsDocument } from '../modules/settings/company-settings.service.js';
import { User } from '../modules/users/user.model.js';

const TAG = 'demo-pipeline';
const PER_STAGE = 5;
const DAY = 24 * 60 * 60 * 1000;

const FIRST = ['Aarav', 'Vivaan', 'Aditya', 'Rohan', 'Kabir', 'Ananya', 'Diya', 'Isha', 'Meera', 'Kavya', 'Arjun', 'Neha', 'Priya', 'Sanjay', 'Rahul', 'Pooja', 'Amit', 'Sneha', 'Vikram', 'Riya', 'Karan', 'Tanvi', 'Manish', 'Divya', 'Yash'];
const LAST = ['Sharma', 'Verma', 'Gupta', 'Nair', 'Rao', 'Kapoor', 'Joshi', 'Mehta', 'Singh', 'Iyer', 'Reddy', 'Khanna', 'Malhotra', 'Bose', 'Patel', 'Desai', 'Chopra', 'Pandey', 'Kulkarni', 'Saxena'];
const CITIES = [['Gurugram', 'Sector 56'], ['Pune', 'Baner'], ['Bengaluru', 'Whitefield'], ['Mumbai', 'Andheri West'], ['Noida', 'Sector 150']];
const REQUIREMENTS = [
  { configuration: '2 BHK', bedrooms: 2, min: 6500000, max: 9000000 },
  { configuration: '3 BHK', bedrooms: 3, min: 10000000, max: 14000000 },
  { configuration: '1 BHK', bedrooms: 1, min: 4000000, max: 5500000 },
  { configuration: '4 BHK', bedrooms: 4, min: 16000000, max: 22000000 },
];
const PRIORITIES = ['hot', 'warm', 'cold', 'warm', 'hot'];
const LOST_REASONS = ['price_too_high', 'not_interested', 'bought_elsewhere', 'no_response', 'financing_issue'];

const pick = (list, i) => list[i % list.length];

async function add(company) {
  const settings = await getSettingsDocument(company._id);
  const stages = [...settings.pipelineStages].filter((s) => s.active !== false).sort((a, b) => a.order - b.order);
  const sources = await LeadSource.find({ companyId: company._id, active: { $ne: false } });
  if (!sources.length) throw new Error('This company has no lead sources. Run npm run seed first.');
  const roles = await Role.find({ companyId: company._id, key: { $in: ['sales_agent', 'telecaller', 'sales_manager'] } }).select('_id');
  const owners = await User.find({ companyId: company._id, status: 'active', roleId: { $in: roles.map((r) => r._id) } });
  const creator = (await User.findOne({ companyId: company._id, status: 'active', email: env.seed.adminEmail })) ?? owners[0];
  if (!owners.length || !creator) throw new Error('No active agents or managers found. Run npm run seed:demo-users first.');

  const have = await Lead.countDocuments({ companyId: company._id, tags: TAG });
  let n = have; // keeps names and phone numbers unique across runs
  let created = 0;
  for (const stage of stages) {
    const existing = await Lead.countDocuments({ companyId: company._id, tags: TAG, stageKey: stage.key });
    for (let k = existing; k < PER_STAGE; k += 1) {
      const name = `${pick(FIRST, n)} ${pick(LAST, n * 7 + 3)}`;
      const phone = `+9199990${String(10000 + n * 37).slice(-5)}`;
      const [city, locality] = pick(CITIES, n);
      const need = pick(REQUIREMENTS, n);
      const owner = pick(owners, n);
      const source = pick(sources, n);
      const enteredDaysAgo = 1 + ((n * 3) % 12); // some stay long enough to show as Stalled
      const stageEnteredAt = new Date(Date.now() - enteredDaysAgo * DAY);
      const seq = await nextSequence(company._id, 'lead');
      const lead = await Lead.create({
        companyId: company._id,
        leadCode: `LD-${String(seq).padStart(6, '0')}`,
        name,
        phone,
        phoneNormalized: phone,
        email: `${name.toLowerCase().replace(/\s+/g, '.')}@example.com`,
        location: { city, locality },
        requirement: {
          purpose: 'buy',
          propertyTypes: ['apartment'],
          budgetMinMinor: need.min * 100,
          budgetMaxMinor: need.max * 100,
          bedrooms: need.bedrooms,
          configuration: need.configuration,
          timeline: pick(['immediate', '1_3_months', '3_6_months'], n),
        },
        sourceId: source._id,
        sourceDetail: source.name,
        stageKey: stage.key,
        stageCategory: stage.category,
        stageEnteredAt,
        priority: pick(PRIORITIES, n),
        lostReasonKey: stage.category === 'lost' ? pick(LOST_REASONS, n) : undefined,
        lostNote: stage.category === 'lost' ? 'Mock data' : undefined,
        ownerId: owner._id,
        teamId: owner.teamId,
        assignedAt: stageEnteredAt,
        assignedBy: creator._id,
        tags: [TAG],
        createdBy: creator._id,
        createdVia: 'manual',
        createdAt: new Date(stageEnteredAt.getTime() - 2 * DAY),
      });
      await LeadActivity.create({ companyId: company._id, leadId: lead._id, type: 'created', summary: `Lead created from ${source.name}`, visibility: 'team', actorId: creator._id, actorName: creator.name });
      await recordStageChange({ companyId: company._id, leadId: lead._id, to: stage, actor: creator, via: 'created', now: stageEnteredAt, lostReasonKey: lead.lostReasonKey });
      n += 1;
      created += 1;
    }
    console.info(`${stage.name}: ${Math.max(existing, PER_STAGE)} demo leads`);
  }
  console.info(`Added ${created} demo lead(s).`);
}

async function clear(company) {
  const leads = await Lead.find({ companyId: company._id, tags: TAG }).select('_id');
  const ids = leads.map((l) => l._id);
  await LeadActivity.deleteMany({ companyId: company._id, leadId: { $in: ids } });
  const removed = await Lead.deleteMany({ companyId: company._id, _id: { $in: ids } });
  console.info(`Removed ${removed.deletedCount} demo lead(s). Their stage-history rows stay, which is harmless.`);
}

async function main() {
  await connectDb();
  const company = await Company.findOne({ slug: env.seed.companySlug });
  if (!company) throw new Error(`Company "${env.seed.companySlug}" was not found. Run npm run seed first.`);
  if (process.argv[2] === 'clear') await clear(company);
  else await add(company);
  await disconnectDb();
}

main().catch(async (error) => {
  console.error(error.message);
  await disconnectDb().catch(() => {});
  process.exit(1);
});
