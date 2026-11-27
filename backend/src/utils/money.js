/** Money is stored in minor units (paise). Text the server writes shows it short, as the screens do: ₹ 75 L, ₹ 1.04 Cr. */
export function shortMoney(minor) {
  const major = minor / 100;
  const abs = Math.abs(major);
  const trim = (n) => String(Math.round(n * 100) / 100);
  if (abs >= 1e7) return `₹ ${trim(major / 1e7)} Cr`;
  if (abs >= 1e5) return `₹ ${trim(major / 1e5)} L`;
  if (abs >= 1e3) return `₹ ${trim(major / 1e3)} K`;
  return `₹ ${Math.round(major).toLocaleString('en-IN')}`;
}
