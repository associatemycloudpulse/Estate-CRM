export const TEN_DIGIT_PHONE_MESSAGE = 'Enter a 10-digit mobile number (country code like +91 is optional)';

/** Exactly 10 digits, optionally after a country code written with "+". Spaces and hyphens are ignored. */
export function isTenDigitPhone(value) {
  return /^(\d{10}|\+91\d{10}|\+(?!91)[1-9]\d{0,2}\d{10})$/.test(String(value).replace(/[\s-]/g, ''));
}
