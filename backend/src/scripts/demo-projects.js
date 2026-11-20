// Adds (or removes) a few demo projects with units so the site-visit, booking and inventory screens have something to pick.
//   node src/scripts/demo-projects.js        add the demo data
//   node src/scripts/demo-projects.js clear  remove it again
// Everything it creates has a slug starting with "demo-" and a name starting with "[Demo]", and "clear" only touches those.
// "clear" leaves a demo unit alone if a booking is attached to it.
import { env } from '../config/env.js';
import { connectDb, disconnectDb } from '../db/index.js';
import { Company } from '../modules/companies/company.model.js';
import { Project } from '../modules/projects/project.model.js';
import { Property } from '../modules/properties/property.model.js';

const PROJECTS = [
  {
    slug: 'demo-green-valley',
    name: '[Demo] Green Valley Residency',
    developerName: 'Demo Developers',
    lifecycleStatus: 'under_construction',
    address: { locality: 'Sector 56', city: 'Gurugram', state: 'Haryana', pincode: '122011' },
    amenities: ['Clubhouse', 'Swimming pool', 'Gym', 'Kids play area'],
    units: [
      ['A-101', 'apartment', '2 BHK', 2, 2, 1, 1050, 7500000],
      ['A-102', 'apartment', '2 BHK', 2, 2, 1, 1075, 7650000],
      ['B-201', 'apartment', '3 BHK', 3, 3, 2, 1520, 11200000],
      ['B-202', 'apartment', '3 BHK', 3, 3, 2, 1540, 11500000],
    ],
  },
  {
    slug: 'demo-skyline-towers',
    name: '[Demo] Skyline Towers',
    developerName: 'Demo Developers',
    lifecycleStatus: 'ready_to_move',
    address: { locality: 'Baner', city: 'Pune', state: 'Maharashtra', pincode: '411045' },
    amenities: ['Rooftop garden', 'Power backup', 'Covered parking'],
    units: [
      ['T1-801', 'apartment', '1 BHK', 1, 1, 8, 620, 4800000],
      ['T1-802', 'apartment', '2 BHK', 2, 2, 8, 940, 7200000],
      ['T2-1204', 'apartment', '3 BHK', 3, 3, 12, 1380, 10400000],
    ],
  },
  {
    slug: 'demo-palm-enclave',
    name: '[Demo] Palm Enclave Plots',
    developerName: 'Demo Developers',
    lifecycleStatus: 'upcoming',
    address: { locality: 'Whitefield', city: 'Bengaluru', state: 'Karnataka', pincode: '560066' },
    amenities: ['Gated community', 'Wide roads', 'Park'],
    units: [
      ['P-01', 'plot', 'Plot', undefined, undefined, undefined, 1200, 6000000],
      ['P-02', 'plot', 'Plot', undefined, undefined, undefined, 1500, 7500000],
    ],
  },
];

async function add(company) {
  for (const p of PROJECTS) {
    const { units, ...fields } = p;
    let project = await Project.findOne({ companyId: company._id, slug: p.slug });
    if (!project) {
      project = await Project.create({ ...fields, companyId: company._id, isPublished: false });
      console.info(`Added project ${project.name}`);
    } else {
      console.info(`Project exists: ${project.name}`);
    }
    for (const [unitNumber, type, configuration, bedrooms, bathrooms, floor, sqft, priceMinorRupees] of units) {
      const slug = `${p.slug}-${unitNumber.toLowerCase()}`;
      if (await Property.exists({ companyId: company._id, slug })) continue;
      await Property.create({
        companyId: company._id,
        projectId: project._id,
        unitNumber,
        title: `${p.name.replace('[Demo] ', '')} ${unitNumber}`,
        slug,
        type,
        configuration,
        bedrooms,
        bathrooms,
        floor,
        area: type === 'plot' ? { plotSqFt: sqft } : { carpetSqFt: sqft },
        priceMinor: priceMinorRupees * 100,
        address: { ...p.address },
        status: 'available',
        isPublished: false,
      });
    }
  }
}

async function clear(company) {
  const projects = await Project.find({ companyId: company._id, slug: /^demo-/ });
  for (const project of projects) {
    const removed = await Property.deleteMany({ companyId: company._id, projectId: project._id, slug: /^demo-/, activeBookingId: null });
    const left = await Property.countDocuments({ companyId: company._id, projectId: project._id });
    console.info(`${project.name}: removed ${removed.deletedCount} unit(s)${left ? `, kept ${left} that have bookings` : ''}`);
    if (!left) await Project.deleteOne({ _id: project._id });
  }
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
