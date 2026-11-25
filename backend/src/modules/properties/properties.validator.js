// Property validation. Money is always an integer number of paise (minor units) so it never suffers float rounding.
import { z } from 'zod';
import { blankToUndefined, objectId } from '../../helpers/common.validator.js';
import { paginationQuerySchema } from '../../utils/pagination.js';
import { FACINGS, LISTING_PURPOSES, PROPERTY_TYPES } from './property.model.js';

const nullableText = (max) => z.union([z.string().trim().max(max), z.null()]);
const optInt = (max = 200) => z.number().int().min(0).max(max);
const positive = z.number().positive();
const price = z.number().int('Price must be a whole number of paise').min(1, 'Price must be greater than zero');
const bool = z.preprocess((v) => (v === 'true' ? true : v === 'false' ? false : v), z.boolean());

const area = z
  .object({ carpetSqFt: positive, builtUpSqFt: positive, superBuiltUpSqFt: positive, plotSqFt: positive })
  .partial();

const address = z
  .object({
    line1: nullableText(200),
    locality: nullableText(80),
    city: nullableText(80),
    state: nullableText(80),
    pincode: nullableText(12),
  })
  .partial();

const base = {
  title: z.string().trim().min(2).max(160),
  description: nullableText(20000),
  type: z.enum(PROPERTY_TYPES),
  listingPurpose: z.enum(LISTING_PURPOSES),
  configuration: nullableText(40),
  bedrooms: optInt(50),
  bathrooms: optInt(50),
  floor: optInt(),
  totalFloors: optInt(),
  facing: z.enum(FACINGS),
  area,
  amenities: z.array(z.string().trim().min(1).max(60)).max(40),
  address,
  isPublished: z.boolean(),
};

export const createPropertyBody = z
  .object({
    projectId: blankToUndefined(objectId.optional()),
    unitNumber: blankToUndefined(z.string().trim().max(40).optional()),
    title: base.title,
    description: blankToUndefined(z.string().trim().max(20000).optional()),
    type: base.type,
    typeOther: blankToUndefined(z.string().trim().max(60).optional()),
    listingPurpose: base.listingPurpose.default('sale'),
    configuration: blankToUndefined(z.string().trim().max(40).optional()),
    bedrooms: base.bedrooms.optional(),
    bathrooms: base.bathrooms.optional(),
    floor: base.floor.optional(),
    totalFloors: base.totalFloors.optional(),
    facing: base.facing.optional(),
    area: area.optional(),
    amenities: base.amenities.optional(),
    address: address.optional(),
    priceMinor: price,
    isPublished: z.boolean().default(false),
  })
  .refine((v) => !v.projectId || v.unitNumber, { message: 'Units inside a project need a unit number', path: ['unitNumber'] })
  .refine((v) => !v.floor || !v.totalFloors || v.floor <= v.totalFloors, {
    message: 'Floor cannot be above the total floors',
    path: ['floor'],
  });

export const updatePropertyBody = z
  .object({
    ...base,
    typeOther: nullableText(60),
    unitNumber: z.string().trim().min(1).max(40),
    projectId: z.union([objectId, z.null()]),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');

export const changePriceBody = z.object({
  priceMinor: price,
  reason: blankToUndefined(z.string().trim().max(200).optional()),
});

/** Only available <-> unavailable can be set by hand. reserved/booked/sold belong to the booking service. */
export const manualStatusBody = z.object({
  status: z.enum(['available', 'unavailable']),
  reason: blankToUndefined(z.string().trim().max(200).optional()),
});

export const listPropertiesQuery = paginationQuerySchema.extend({
  projectId: objectId.optional(),
  status: z.enum(['available', 'reserved', 'booked', 'sold', 'unavailable']).optional(),
  type: z.enum(PROPERTY_TYPES).optional(),
  listingPurpose: z.enum(LISTING_PURPOSES).optional(),
  bedrooms: z.coerce.number().int().min(0).optional(),
  configuration: z.string().trim().max(40).optional(),
  facing: z.enum(FACINGS).optional(),
  minPrice: z.coerce.number().int().min(0).optional(),
  maxPrice: z.coerce.number().int().min(0).optional(),
  standalone: bool.optional(),
  archived: z.enum(['exclude', 'only', 'include']).default('exclude'),
});
