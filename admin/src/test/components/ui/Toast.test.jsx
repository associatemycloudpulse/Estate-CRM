import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useNotice } from '@/hooks/useNotice';
import { useToast } from '@/hooks/useToast';
import { TOAST_MS, useToastStore } from '@/store/toast.store';
import { ToastHost } from '@/components/ui/ToastHost';

beforeEach(() => useToastStore.getState().clear());
afterEach(() => vi.useRealTimers());

describe('toast store', () => {
  it('queues messages in order and returns an id', () => {
    const a = useToastStore.getState().push('First');
    const b = useToastStore.getState().push('Second', 'danger');
    expect(b).toBeGreaterThan(a);
    expect(useToastStore.getState().toasts.map((t) => [t.message, t.variant])).toEqual([['First', 'success'], ['Second', 'danger']]);
  });

  it('ignores blank messages', () => {
    expect(useToastStore.getState().push('   ')).toBeNull();
    expect(useToastStore.getState().push(undefined)).toBeNull();
    expect(useToastStore.getState().toasts).toHaveLength(0);
  });

  it('shows a double-clicked message once, but allows it again later or with another kind', () => {
    vi.useFakeTimers();
    const first = useToastStore.getState().push('Saved.');
    expect(useToastStore.getState().push('Saved.')).toBe(first);
    expect(useToastStore.getState().toasts).toHaveLength(1);
    useToastStore.getState().push('Saved.', 'danger'); // a different kind is a different message
    expect(useToastStore.getState().toasts).toHaveLength(2);
    vi.advanceTimersByTime(2000);
    useToastStore.getState().push('Saved.');
    expect(useToastStore.getState().toasts).toHaveLength(3);
  });

  it('keeps at most four, dropping the oldest', () => {
    for (let i = 1; i <= 6; i += 1) useToastStore.getState().push(`Message ${i}`);
    expect(useToastStore.getState().toasts.map((t) => t.message)).toEqual(['Message 3', 'Message 4', 'Message 5', 'Message 6']);
  });

  it('dismisses one or all', () => {
    const a = useToastStore.getState().push('A');
    useToastStore.getState().push('B');
    useToastStore.getState().dismiss(a);
    expect(useToastStore.getState().toasts.map((t) => t.message)).toEqual(['B']);
    useToastStore.getState().clear();
    expect(useToastStore.getState().toasts).toEqual([]);
  });

  it('errors stay longer than successes', () => {
    expect(TOAST_MS.danger).toBeGreaterThan(TOAST_MS.success);
  });
});

describe('ToastHost', () => {
  it('shows a success toast politely and an error toast as an alert', () => {
    render(<ToastHost />);
    act(() => {
      useToastStore.getState().push('Template created.');
      useToastStore.getState().push('Could not save', 'danger');
    });
    expect(screen.getByRole('status')).toHaveTextContent('Template created.');
    expect(screen.getByRole('alert')).toHaveTextContent('Could not save');
  });

  it('closes by hand with the × button', async () => {
    render(<ToastHost />);
    act(() => {
      useToastStore.getState().push('Hello');
    });
    await userEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }));
    await waitFor(() => expect(screen.queryByText('Hello')).not.toBeInTheDocument());
    expect(useToastStore.getState().toasts).toHaveLength(0);
  });

  it('closes by itself after its time', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(<ToastHost />);
    act(() => {
      useToastStore.getState().push('Vanishing');
    });
    expect(screen.getByText('Vanishing')).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(TOAST_MS.success + 500);
    });
    await waitFor(() => expect(useToastStore.getState().toasts).toHaveLength(0));
  });

  it('stacks several toasts', () => {
    render(<ToastHost />);
    act(() => {
      useToastStore.getState().push('One');
      useToastStore.getState().push('Two');
      useToastStore.getState().push('Three', 'warning');
    });
    expect(screen.getAllByRole('status')).toHaveLength(3);
  });
});

describe('ToastHost behaviour', () => {
  it('titles each kind so it is clear at a glance', () => {
    render(<ToastHost />);
    act(() => {
      const t = useToastStore.getState();
      t.push('a');
      t.push('b', 'danger');
      t.push('c', 'warning');
      t.push('d', 'info');
    });
    for (const title of ['Success', 'Something went wrong', 'Please note', 'Info']) expect(screen.getByText(title)).toBeInTheDocument();
  });

  it('stays while the pointer is over it, then leaves after the time that was left', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(<ToastHost />);
    act(() => {
      useToastStore.getState().push('Read me');
    });
    const toast = screen.getByRole('status');
    act(() => {
      vi.advanceTimersByTime(TOAST_MS.success - 1000);
    });
    await userEvent.hover(toast); // 1 second left, now paused
    act(() => {
      vi.advanceTimersByTime(TOAST_MS.success * 3);
    });
    expect(screen.getByText('Read me')).toBeInTheDocument();
    await userEvent.unhover(toast);
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    await waitFor(() => expect(useToastStore.getState().toasts).toHaveLength(0));
  });
});

describe('hooks', () => {
  it('useToast raises each kind', () => {
    const { result } = renderHook(() => useToast());
    act(() => {
      result.current.success('S');
      result.current.error('E');
      result.current.warning('W');
      result.current.info('I');
    });
    expect(useToastStore.getState().toasts.map((t) => t.variant)).toEqual(['success', 'danger', 'warning', 'info']);
  });

  it('useNotice keeps its old shape but raises toasts', () => {
    const { result } = renderHook(() => useNotice());
    expect(result.current.notice).toBeNull();
    act(() => result.current.show('Done.'));
    act(() => result.current.show('Failed.', 'danger'));
    expect(useToastStore.getState().toasts.map((t) => [t.message, t.variant])).toEqual([['Done.', 'success'], ['Failed.', 'danger']]);
    act(() => result.current.clear());
    expect(useToastStore.getState().toasts).toHaveLength(0);
  });

  it('useNotice returns stable functions, so effects that depend on them do not re-run', () => {
    const { result, rerender } = renderHook(() => useNotice());
    const { show, clear } = result.current;
    rerender();
    expect(result.current.show).toBe(show);
    expect(result.current.clear).toBe(clear);
  });
});
