import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';

// Tests never talk to a real server. A request nobody mocked fails the way a lost connection does, instead of reaching
// whatever happens to listen on the test origin (a stray 401 there would look like "your session ended").
// Tests that need fetch (lib/api/http.test.js) stub it themselves.
beforeEach(() => {
  vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Network is disabled in tests')));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
