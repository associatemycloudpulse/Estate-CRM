const E164 = /^\+[1-9]\d{7,14}$/;

/**
 * Normalises a phone number to E.164, or returns null when it is not valid.
 * A bare 10-digit number (or one with a leading 0 / 91) is treated as Indian.
 */
export function normalizePhone(input, defaultCountryCode = '91') {
  if (input == null) return null;
  const raw = String(input).trim();
  if (!raw) return null;
  const hasPlus = raw.startsWith('+');
  let digits = raw.replace(/\D/g, '');
  if (!digits) return null;

  let candidate;
  if (hasPlus) {
    candidate = `+${digits}`;
  } else if (digits.startsWith('00')) {
    candidate = `+${digits.slice(2)}`;
  } else {
    if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
    if (digits.length === 10) candidate = `+${defaultCountryCode}${digits}`;
    else if (digits.length === 12 && digits.startsWith(defaultCountryCode)) candidate = `+${digits}`;
    else candidate = `+${digits}`;
  }
  return E164.test(candidate) ? candidate : null;
}

/** Exactly 10 digits, optionally after a country code written with "+". Spaces and hyphens are ignored. */
export function isTenDigitPhone(value) {
  return /^(\d{10}|\+91\d{10}|\+(?!91)[1-9]\d{0,2}\d{10})$/.test(String(value).replace(/[\s-]/g, ''));
}

/** Shows only the last two digits, e.g. `+91••••••••10`. */
export function maskPhone(phone) {
  if (!phone) return phone;
  const tail = String(phone).slice(-2);
  return `${String(phone).slice(0, 3)}${'•'.repeat(Math.max(String(phone).length - 5, 4))}${tail}`;
}

export function maskEmail(email) {
  if (!email) return email;
  const [user, domain] = String(email).split('@');
  return `${user.charAt(0)}•••@${domain ?? ''}`;
}
