/** Builds `?a=1&b=2` from an object, skipping empty values. */
export function toQueryString(params = {}) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}

/**
 * Maps an ApiError's validation details to `{ fieldName: message }` so forms can
 * show server errors beside the right input. Unmapped errors come back as `_form`.
 */
export function fieldErrorsFromApi(error) {
  const out = {};
  const details = Array.isArray(error?.details) ? error.details : [];
  for (const d of details) {
    if (d?.path && !out[d.path]) out[d.path] = d.message;
  }
  if (!Object.keys(out).length) out._form = error?.message || 'Something went wrong';
  if (error?.details?.existingFollowUpId) out._existingFollowUpId = error.details.existingFollowUpId;
  return out;
}
