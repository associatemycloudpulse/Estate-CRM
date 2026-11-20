import { z } from 'zod';

export const DEFAULT_LIMIT = 20;
export const MAX_LIMIT = 100;

/** Reusable Zod schema: ?page=1&limit=20&sort=-createdAt&search=term */
export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(MAX_LIMIT).default(DEFAULT_LIMIT),
  sort: z.string().trim().max(100).optional(),
  search: z.string().trim().max(100).optional(),
});

export function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Turns `sort=-createdAt,name` into a Mongo sort object, keeping only
 * whitelisted fields so clients can't sort on unindexed/private columns.
 */
export function buildSort(sortParam, allowedFields, fallback = { createdAt: -1 }) {
  if (!sortParam) return fallback;
  const sort = {};
  for (const part of String(sortParam).split(',')) {
    const desc = part.startsWith('-');
    const field = part.replace(/^[-+]/, '').trim();
    if (allowedFields.includes(field)) sort[field] = desc ? -1 : 1;
  }
  return Object.keys(sort).length ? sort : fallback;
}

/** Case-insensitive, regex-escaped OR search across the given fields. */
export function buildSearchFilter(term, fields) {
  if (!term || !fields?.length) return {};
  const rx = new RegExp(escapeRegex(term), 'i');
  return { $or: fields.map((field) => ({ [field]: rx })) };
}

/**
 * Runs a server-side paginated query.
 * Returns `{ data, meta: { page, limit, total, totalPages, hasNext, hasPrev } }`.
 */
export async function paginate(
  Model,
  filter,
  { page = 1, limit = DEFAULT_LIMIT, sort, select, populate, lean = true } = {},
) {
  const safeLimit = Math.min(Math.max(Number(limit) || DEFAULT_LIMIT, 1), MAX_LIMIT);
  const safePage = Math.max(Number(page) || 1, 1);

  let query = Model.find(filter)
    .sort(sort ?? { createdAt: -1 })
    .skip((safePage - 1) * safeLimit)
    .limit(safeLimit);
  if (select) query = query.select(select);
  if (populate) query = query.populate(populate);
  if (lean) query = query.lean();

  const [data, total] = await Promise.all([query.exec(), Model.countDocuments(filter)]);
  const totalPages = Math.max(Math.ceil(total / safeLimit), 1);

  return {
    data,
    meta: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages,
      hasNext: safePage < totalPages,
      hasPrev: safePage > 1,
    },
  };
}
