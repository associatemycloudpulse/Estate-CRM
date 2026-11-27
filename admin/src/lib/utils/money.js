/** Money is stored in minor units (paise). The UI works in whole currency units. */

/** "50,00,000" or "1.5" -> minor units; blank or invalid -> null. */
export function toMinor(value) {
  if (value === '' || value == null) return null;
  const n = Number(String(value).replace(/,/g, ''));
  return Number.isFinite(n) ? Math.round(n * 100) : null;
}

export function fromMinor(minor) {
  return minor == null ? '' : String(minor / 100);
}

/**
 * How money is shown everywhere: short, as ₹ 25 K, ₹ 75 L, ₹ 1.04 Cr. Change it here and every screen follows.
 */
export function formatMoney(minor, currency = 'INR') {
  return compactMoney(minor, currency);
}

/**
 * Every rupee, e.g. ₹12,34,567. Only for hover text and for limits a person must type against ("only ... is still due"),
 * where a rounded figure would mislead.
 */
export function exactMoney(minor, currency = 'INR') {
  if (minor == null) return '—';
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency, maximumFractionDigits: 0 }).format(minor / 100);
}

/**
 * Short money: ₹ 1.04 Cr, ₹ 75 L, ₹ 25 K.
 * Other currencies use the browser's compact notation.
 */
export function compactMoney(minor, currency = 'INR') {
  if (minor == null) return '—';
  const major = minor / 100;
  if (currency === 'INR') {
    const abs = Math.abs(major);
    const trim = (n) => String(Math.round(n * 100) / 100);
    if (abs >= 1e7) return `₹ ${trim(major / 1e7)} Cr`;
    if (abs >= 1e5) return `₹ ${trim(major / 1e5)} L`;
    if (abs >= 1e3) return `₹ ${trim(major / 1e3)} K`;
    return `₹ ${Math.round(major).toLocaleString('en-IN')}`;
  }
  return new Intl.NumberFormat('en', { style: 'currency', currency, notation: 'compact', maximumFractionDigits: 1 }).format(major);
}

/** What a typed amount reads as (₹ 75 L, ₹ 1.2 Cr), or null while the box is empty or not yet a positive number. */
export function amountPreview(value, currency = 'INR') {
  const minor = toMinor(value);
  return minor != null && minor > 0 ? compactMoney(minor, currency) : null;
}

/** True for a positive, finite amount typed in whole currency units. */
export function isPositiveAmount(value) {
  const minor = toMinor(value);
  return minor != null && minor > 0;
}
