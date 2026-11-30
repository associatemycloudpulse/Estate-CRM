import { render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useActivityHeartbeat } from '@/lib/auth/useActivityHeartbeat';

vi.mock('@/features/auth/api/auth.api', () => ({ authApi: { activity: vi.fn().mockResolvedValue({}) } }));
const { authApi } = await import('@/features/auth/api/auth.api');

function Probe() {
  useActivityHeartbeat();
  return null;
}
const touch = (type = 'pointerdown') => window.dispatchEvent(new Event(type, { bubbles: true }));

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-20T10:00:00Z'));
  authApi.activity.mockClear();
});
afterEach(() => {
  vi.useRealTimers();
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
});

describe('useActivityHeartbeat', () => {
  it('reports the first genuine touch straight away', () => {
    render(<Probe />);
    touch('keydown');
    expect(authApi.activity).toHaveBeenCalledTimes(1);
  });

  it('reports at most once a minute, then once more after the minute for activity in between', async () => {
    render(<Probe />);
    touch();
    touch('wheel');
    touch('scroll');
    expect(authApi.activity).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(90_000);
    expect(authApi.activity).toHaveBeenCalledTimes(2);
  });

  it('says nothing while the person does nothing (background work is not activity)', async () => {
    render(<Probe />);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(authApi.activity).not.toHaveBeenCalled();
  });

  it('ignores input while the tab is hidden, and stops listening when it unmounts', () => {
    const view = render(<Probe />);
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    touch();
    expect(authApi.activity).not.toHaveBeenCalled();
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    view.unmount();
    touch();
    expect(authApi.activity).not.toHaveBeenCalled();
  });
});
