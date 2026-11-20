// What a message carries beyond its text: attachments (any channel) and, for email, the HTML part and headers. Rebuilt from the stored
// message on every attempt, so a retry sends exactly what the first try would have.
import { readFileBuffer } from '../../helpers/storage.service.js';
import { Campaign } from '../campaigns/campaign.model.js';
import { linkFor, placeholdersOfCampaign, renderEmail, varsForLead } from '../campaigns/campaign-render.service.js';
import { Company } from '../companies/company.model.js';
import { User } from '../users/user.model.js';

export async function deliveryExtras(record, lead) {
  const extras = {};
  if (record.attachments?.length) {
    extras.attachments = await Promise.all(record.attachments.map(async (a) => ({ name: a.name, mime: a.mime, content: await readFileBuffer(a.key) })));
  }
  if (record.channel === 'email' && record.campaignId) {
    const campaign = await Campaign.findById(record.campaignId);
    if (campaign) {
      const [company, creator] = await Promise.all([Company.findById(record.companyId).select('name'), User.findById(campaign.createdBy).select('name')]);
      const { vars } = await varsForLead({ companyId: record.companyId, lead, agentName: creator?.name, companyName: company?.name, needed: placeholdersOfCampaign(campaign) });
      const mail = renderEmail({ campaign, vars, link: linkFor(record.companyId, lead._id) });
      extras.html = mail.html;
      extras.headers = mail.headers;
    }
  } else if (record.channel === 'email' && record.html) {
    extras.html = record.html;
  }
  return extras;
}
