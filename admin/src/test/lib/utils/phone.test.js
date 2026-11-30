import { describe, expect, it } from 'vitest';
import { isTenDigitPhone } from '@/lib/utils/phone';

describe('isTenDigitPhone', () => {
  it.each(['9876543210', '98765 43210', '98765-43210', '+91 98765 43210', '+919876543210', '+1 2025550123', '+971 5012345678'])('accepts %s', (value) => {
    expect(isTenDigitPhone(value)).toBe(true);
  });

  it.each(['88888855', '987654321', '98765432101', '+91 987654321', '+91 98765 432101', '919876543210', '98765abcde', '++919876543210'])('rejects %s', (value) => {
    expect(isTenDigitPhone(value)).toBe(false);
  });
});
