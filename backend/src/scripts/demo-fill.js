// Fills the EMPTY fields of the existing leads, follow-ups and site visits with realistic demo values, so every card,
// detail page and form has something to show. Fields that already have a value are never changed.
//   node src/scripts/demo-fill.js
// There is no "clear": the values are ordinary data once written. Run it only on a development database.
import { env } from '../config/env.js';
import { connectDb, disconnectDb } from '../db/index.js';
import { Company } from '../modules/companies/company.model.js';
import { Lead } from '../modules/leads/lead.model.js';
import { FollowUp } from '../modules/follow-ups/follow-up.model.js';
import { SiteVisit } from '../modules/site-visits/site-visit.model.js';

const pick = (list, i) => list[i % list.length];
const isEmpty = (v) => v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);

/** Sets each key of `values` that is empty on `doc`; returns the $set object (empty when nothing is missing). */
function missing(doc, values) {
  const set = {};
  for (const [path, value] of Object.entries(values)) {
    const current = path.split('.').reduce((o, k) => (o == null ? o : o[k]), doc);
    if (isEmpty(current)) set[path] = value;
  }
  return set;
}

const CITIES = [
  ['Gurugram', 'Sector 56', ['Sector 54', 'Golf Course Road']],
  ['Pune', 'Baner', ['Wakad', 'Hinjewadi']],
  ['Bengaluru', 'Whitefield', ['Sarjapur', 'Hebbal']],
  ['Mumbai', 'Andheri West', ['Powai', 'Thane']],
  ['Noida', 'Sector 150', ['Sector 137', 'Greater Noida West']],
];
const CONFIGS = [
  ['2 BHK', 2, 950, 1200, ['apartment'], 7000000, 9000000, ['Parking', 'Gym', 'Clubhouse']],
  ['3 BHK', 3, 1350, 1700, ['apartment', 'villa'], 10000000, 14000000, ['Garden', 'Swimming pool', 'Power backup']],
  ['1 BHK', 1, 550, 750, ['apartment'], 4000000, 5500000, ['Lift', 'Security']],
  ['Plot', 0, 1200, 2400, ['plot'], 5000000, 8000000, ['Gated community', 'Wide roads']],
];
const PURPOSES = ['buy', 'invest', 'buy', 'rent'];
const TIMELINES = ['immediate', '1_3_months', '3_6_months', '6_plus_months'];
const SOURCE_DETAIL = ['Facebook lead form', 'Google search ad', '99acres enquiry', 'Walk-in at site office', 'Referral from a customer'];
const CAMPAIGNS = ['Diwali Offer 2026', 'Green Valley Launch', 'Monsoon Site Visit Drive', 'Skyline Towers Preview'];
const TAGS = [['first-time-buyer', 'loan-needed'], ['investor', 'nri'], ['family', 'ready-to-move'], ['senior-citizen', 'cash-buyer']];
const NOTES = [
  'Prefers a higher floor with a park-facing view. Needs a home loan; salaried.',
  'Looking for an investment unit with good rental yield. Can decide within a month.',
  'Wants a gated society close to a school. Family of four, visiting with parents.',
  'Comparing two other projects in the area. Wants a flexible payment plan.',
];

async function fillLeads(companyId) {
  const leads = await Lead.find({ companyId, archivedAt: { $exists: false } }).sort({ createdAt: 1 }).lean();
  let touched = 0;
  for (const [i, lead] of leads.entries()) {
    const [city, locality, preferred] = pick(CITIES, i);
    const [configuration, bedrooms, minArea, maxArea, propertyTypes, minBudget, maxBudget, features] = pick(CONFIGS, i);
    const phoneTail = String(9000000000 + ((i * 7919 + 11) % 99999999)).slice(0, 10);
    const set = missing(lead, {
      altPhone: `+91${phoneTail}`,
      altPhoneNormalized: phoneTail,
      email: `${lead.name.toLowerCase().replace(/[^a-z]+/g, '.').replace(/^\.|\.$/g, '')}@example.com`,
      'location.city': city,
      'location.locality': locality,
      'location.preferredLocations': preferred,
      'requirement.purpose': pick(PURPOSES, i),
      'requirement.propertyTypes': propertyTypes,
      'requirement.budgetMinMinor': minBudget * 100,
      'requirement.budgetMaxMinor': maxBudget * 100,
      'requirement.bedrooms': bedrooms,
      'requirement.minAreaSqFt': minArea,
      'requirement.maxAreaSqFt': maxArea,
      'requirement.configuration': configuration,
      'requirement.features': features,
      'requirement.timeline': pick(TIMELINES, i),
      'requirement.notes': pick(NOTES, i),
      sourceDetail: pick(SOURCE_DETAIL, i),
      campaignName: pick(CAMPAIGNS, i),
      'attribution.utmSource': pick(['facebook', 'google', '99acres', 'direct', 'referral'], i),
      'attribution.utmMedium': pick(['cpc', 'social', 'listing', 'organic'], i),
      'attribution.utmCampaign': pick(['diwali-offer', 'green-valley-launch', 'monsoon-visits', 'skyline-preview'], i),
      'attribution.landingPage': 'https://example.com/projects/green-valley',
      tags: pick(TAGS, i),
      firstContactedAt: new Date(lead.createdAt.getTime() + 30 * 60 * 1000),
      lastContactedAt: new Date(lead.createdAt.getTime() + 26 * 60 * 60 * 1000),
    });
    if (!Object.keys(set).length) continue;
    await Lead.updateOne({ _id: lead._id }, { $set: set });
    touched += 1;
  }
  return { total: leads.length, touched };
}

const TASK_NOTES = {
  call: 'Call and discuss the budget, preferred floor and the timeline for the purchase.',
  whatsapp: 'Send the brochure, floor plan and the current price sheet on WhatsApp.',
  email: 'Email the payment plan and the loan eligibility checklist.',
  meeting: 'Meet at the site office to walk through the layout and the sample flat.',
  site_visit: 'Confirm the visit slot, the meeting point and who is coming along.',
  task: 'Prepare the quotation and share it with the customer for review.',
};
const OUTCOMES = [
  ['interested', 'Customer liked the project and asked for a site visit.'],
  ['callback', 'Busy right now, asked to be called again in the evening.'],
  ['negotiating', 'Discussed the price; wants a better payment plan.'],
];

async function fillFollowUps(companyId) {
  const items = await FollowUp.find({ companyId }).lean();
  let touched = 0;
  for (const [i, f] of items.entries()) {
    const values = { notes: TASK_NOTES[f.type] ?? TASK_NOTES.task, reminderMinutesBefore: 30 };
    if (f.status === 'completed') {
      const [, text] = pick(OUTCOMES, i);
      values.outcome = text;
      values.completedAt = f.dueAt;
    }
    const set = missing(f, values);
    if (!Object.keys(set).length) continue;
    await FollowUp.updateOne({ _id: f._id }, { $set: set });
    touched += 1;
  }
  return { total: items.length, touched };
}

const MEETING_POINTS = ['Site office, main gate', 'Sales gallery, ground floor', 'Reception of the show apartment', 'Parking area near the clubhouse'];
const PURPOSES_V = ['first_visit', 'family_visit', 'revisit', 'negotiation'];
const FEEDBACK = [
  ['Liked the layout and the amenities. Wants to bring the family for a second look.', 'Price is slightly above the budget.', 'high', 'Share the payment plan and book a family visit.'],
  ['Good location, but wants a higher floor.', 'Parking count and the maintenance charges.', 'medium', 'Send options on higher floors.'],
  ['Comparing with another project nearby.', 'Possession date is later than expected.', 'low', 'Follow up after one week.'],
];

async function fillSiteVisits(companyId) {
  const leads = new Map((await Lead.find({ companyId }, 'name phone').lean()).map((l) => [String(l._id), l]));
  const visits = await SiteVisit.find({ companyId }).lean();
  let touched = 0;
  for (const [i, v] of visits.entries()) {
    const lead = leads.get(String(v.leadId));
    const values = {
      meetingPoint: pick(MEETING_POINTS, i),
      notes: 'Bring an ID proof. Parking is available inside the project.',
      contactName: lead?.name,
      contactPhone: lead?.phone,
    };
    if (v.status === 'completed') {
      const [feedback, objections, interestLevel, nextStep] = pick(FEEDBACK, i);
      Object.assign(values, {
        'outcome.attendees': 2 + (i % 3),
        'outcome.feedback': feedback,
        'outcome.objections': objections,
        'outcome.interestLevel': interestLevel,
        'outcome.nextStep': nextStep,
        completedAt: new Date(new Date(v.scheduledAt).getTime() + (v.durationMinutes ?? 60) * 60 * 1000),
      });
    }
    if (v.status === 'cancelled') values.cancelReason = 'Customer is travelling and will reschedule.';
    if (v.status === 'confirmed' || v.status === 'completed') values.confirmedAt = new Date(new Date(v.scheduledAt).getTime() - 24 * 60 * 60 * 1000);
    if (v.purpose == null) values.purpose = pick(PURPOSES_V, i);
    const set = missing(v, values);
    if (!Object.keys(set).length) continue;
    await SiteVisit.updateOne({ _id: v._id }, { $set: set });
    touched += 1;
  }
  return { total: visits.length, touched };
}

async function main() {
  await connectDb();
  const company = await Company.findOne({ slug: env.seed.companySlug });
  if (!company) throw new Error(`Company "${env.seed.companySlug}" was not found. Run npm run seed first.`);
  console.info('Leads      ', await fillLeads(company._id));
  console.info('Follow-ups ', await fillFollowUps(company._id));
  console.info('Site visits', await fillSiteVisits(company._id));
  await disconnectDb();
}

main().catch(async (error) => {
  console.error(error.message);
  await disconnectDb().catch(() => {});
  process.exit(1);
});
