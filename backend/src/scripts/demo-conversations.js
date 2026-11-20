// Adds (or removes) demo WhatsApp and email conversations on the first few leads, so the Inbox and the lead
// conversation panels have something to show.
//   node src/scripts/demo-conversations.js        add the demo messages
//   node src/scripts/demo-conversations.js clear  remove them again
// Every message it creates has provider "demo" and a providerMessageId starting with "demo-"; "clear" only touches those.
// They are mock data: nothing was sent to anyone, and the delivery states are only examples.
import { env } from '../config/env.js';
import { connectDb, disconnectDb } from '../db/index.js';
import { Company } from '../modules/companies/company.model.js';
import { Communication } from '../modules/communications/communication.model.js';
import { Lead } from '../modules/leads/lead.model.js';
import { User } from '../modules/users/user.model.js';

const MINUTE = 60 * 1000;

// [channel, direction, minutes ago, status, text, subject?]  one list per lead (in the order the leads are found).
const CONVERSATIONS = [
  [
    ['whatsapp', 'out', 2880, 'read', 'Hello {name}, thanks for your interest in Green Valley Residency. Would you like to see the 2 BHK and 3 BHK options?'],
    ['whatsapp', 'in', 2820, 'received', 'Yes please. What is the price range for a 3 BHK?'],
    ['whatsapp', 'out', 2800, 'read', 'The 3 BHK units start at about 1.12 Cr. I can share the brochure and the payment plan.'],
    ['whatsapp', 'in', 95, 'received', 'Can we visit this Saturday around 11 am?'],
  ],
  [
    ['email', 'out', 4320, 'delivered', 'Hi {name}, as discussed, please find the details of Skyline Towers below. Let me know a time that suits you for a call.', 'Skyline Towers: details and pricing'],
    ['email', 'in', 4100, 'received', 'Thanks, the 2 BHK looks good. Is a loan facility available?', 'Re: Skyline Towers: details and pricing'],
    ['email', 'out', 4000, 'sent', 'Yes, we work with several banks and can help with the loan paperwork. Shall I set up a call?', 'Re: Skyline Towers: details and pricing'],
  ],
  [
    ['whatsapp', 'out', 1500, 'delivered', 'Hi {name}, your site visit is confirmed for tomorrow at 4 pm. Reply here if you need to change the time.'],
    ['whatsapp', 'in', 1440, 'received', 'Confirmed, I will be there.'],
    ['whatsapp', 'out', 1430, 'delivered', 'Great, see you then.'],
  ],
  [
    ['whatsapp', 'out', 600, 'failed', 'Hi {name}, following up on your enquiry. Are you still looking for a plot in Whitefield?', undefined, 'The number is not on WhatsApp.'],
    ['email', 'out', 590, 'bounced', 'Hi {name}, we tried reaching you on WhatsApp. Please reply here if you are still interested in Palm Enclave Plots.', 'Palm Enclave Plots'],
  ],
  [
    ['whatsapp', 'in', 40, 'received', 'Hi, I saw your ad. Is the Baner project ready to move in?'],
    ['whatsapp', 'in', 38, 'received', 'Also, are 1 BHK units available?'],
  ],
  [
    ['email', 'in', 200, 'received', 'Please send the floor plan and the possession date for Block B.', 'Floor plan request'],
    ['email', 'out', 150, 'sent', 'Hi {name}, the floor plan is attached. Possession is expected in about 18 months.', 'Re: Floor plan request'],
  ],
];

async function add(company) {
  if (await Communication.exists({ companyId: company._id, provider: 'demo' })) {
    console.info('Demo conversations already exist. Run with "clear" first to add them again.');
    return;
  }
  const leads = await Lead.find({ companyId: company._id, archivedAt: { $exists: false } }).sort({ createdAt: 1 }).limit(CONVERSATIONS.length);
  if (leads.length === 0) throw new Error('There are no leads to attach conversations to. Run npm run seed first.');
  const sender = await User.findOne({ companyId: company._id, email: { $in: ['superadmin@estate.local', 'demo.superadmin@estate.local'] } }) ?? (await User.findOne({ companyId: company._id }));
  const now = Date.now();
  let count = 0;
  for (const [index, lead] of leads.entries()) {
    for (const [i, [channel, direction, minutesAgo, status, text, subject, error]] of CONVERSATIONS[index].entries()) {
      const at = new Date(now - minutesAgo * MINUTE);
      const outbound = direction === 'out';
      await Communication.create({
        companyId: company._id,
        leadId: lead._id,
        channel,
        direction,
        subject,
        body: text.replace('{name}', lead.name.split(' ')[0]),
        status,
        provider: 'demo',
        providerMessageId: status === 'failed' || status === 'bounced' ? undefined : `demo-${lead._id}-${i}`,
        error,
        attempts: outbound ? 1 : 0,
        sentBy: outbound ? sender?._id : undefined,
        // Customer messages sent in the last few hours stay unread so the Inbox badge has something to count.
        readAt: outbound || minutesAgo > 120 ? at : undefined,
        createdAt: at,
        updatedAt: at,
      });
      count += 1;
    }
  }
  console.info(`Added ${count} demo messages on ${leads.length} lead(s).`);
}

async function clear(company) {
  const removed = await Communication.deleteMany({ companyId: company._id, provider: 'demo' });
  console.info(`Removed ${removed.deletedCount} demo message(s).`);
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
