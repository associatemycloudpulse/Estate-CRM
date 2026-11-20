export function slugify(text) {
  const slug = String(text ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return slug || 'item';
}

/** First free slug for the company: `base`, `base-2`, `base-3`, ... */
export async function uniqueSlug(Model, companyId, text) {
  const base = slugify(text);
  let slug = base;
  for (let n = 2; await Model.exists({ companyId, slug }); n += 1) slug = `${base}-${n}`;
  return slug;
}
