import { describe, expect, it } from 'vitest';
import { fieldErrorsFromApi, toQueryString } from '@/lib/api/query';

describe('toQueryString', () => {
  it('skips empty values and encodes the rest', () => {
    expect(toQueryString({ page: 2, search: 'a b', status: '', x: undefined, y: null })).toBe('?page=2&search=a+b');
    expect(toQueryString({})).toBe('');
  });
});

describe('fieldErrorsFromApi', () => {
  it('maps validation details to fields', () => {
    const err = { details: [{ in: 'body', path: 'email', message: 'Invalid email' }] };
    expect(fieldErrorsFromApi(err)).toEqual({ email: 'Invalid email' });
  });
  it('falls back to a form-level message', () => {
    expect(fieldErrorsFromApi({ message: 'Duplicate' })).toEqual({ _form: 'Duplicate' });
  });
});
