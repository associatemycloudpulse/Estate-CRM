// Project validation. `city` is the only required address part (the public site and filters group by it).
import { z } from 'zod';
import { blankToUndefined } from '../../helpers/common.validator.js';
import { paginationQuerySchema } from '../../utils/pagination.js';
import { PROJECT_STATUSES, PROJECT_TYPES } from './project.model.js';
import { objectId } from '../../helpers/common.validator.js';

const text = (max) => blankToUndefined(z.string().trim().max(max).optional());
const nullableText = (max) => z.union([z.string().trim().max(max), z.null()]);
const list = (max, item) => z.array(z.string().trim().min(1).max(item)).max(max);
const bool = z.preprocess((v) => (v === 'true' ? true : v === 'false' ? false : v), z.boolean());

const coordinates = z
  .object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) })
  .strict();

const address = z.object({
  line1: nullableText(200).optional(),
  locality: nullableText(80).optional(),
  city: z.string().trim().min(2).max(80),
  state: nullableText(80).optional(),
  pincode: nullableText(12).optional(),
});

export const createProjectBody = z.object({
  name: z.string().trim().min(2).max(120),
  description: text(20000),
  developerName: text(120),
  rera: z.object({ number: text(60), validUntil: z.coerce.date().optional() }).optional(),
  address,
  lifecycleStatus: z.enum(PROJECT_STATUSES).default('upcoming'),
  projectType: z.enum(PROJECT_TYPES).default('residential'),
  managerId: blankToUndefined(objectId.optional()),
  coordinates: coordinates.optional(),
  expectedCompletionDate: z.coerce.date().optional(),
  amenities: list(40, 60).optional(),
  isPublished: z.boolean().default(false),
});

export const updateProjectBody = z
  .object({
    name: z.string().trim().min(2).max(120),
    description: nullableText(20000),
    developerName: nullableText(120),
    rera: z.object({ number: nullableText(60), validUntil: z.union([z.coerce.date(), z.null()]) }).partial(),
    address: address.partial(),
    lifecycleStatus: z.enum(PROJECT_STATUSES),
    projectType: z.enum(PROJECT_TYPES),
    managerId: z.union([objectId, z.null()]),
    coordinates: z.union([coordinates, z.null()]),
    expectedCompletionDate: z.union([z.coerce.date(), z.null()]),
    amenities: list(40, 60),
    isPublished: z.boolean(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');

export const listProjectsQuery = paginationQuerySchema.extend({
  lifecycleStatus: z.enum(PROJECT_STATUSES).optional(),
  projectType: z.enum(PROJECT_TYPES).optional(),
  managerId: objectId.optional(),
  city: z.string().trim().max(80).optional(),
  isPublished: bool.optional(),
  archived: z.enum(['exclude', 'only', 'include']).default('exclude'),
});
