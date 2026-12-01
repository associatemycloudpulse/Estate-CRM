import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { DateTimePicker, parseTypedDateTime } from '@/components/forms/DateTimePicker';

function Box({ onValue = () => {}, initial = '', ...props }) {
  const [value, setValue] = useState(initial);
  return (
    <DateTimePicker
      aria-label="When"
      value={value}
      onChange={(next) => {
        setValue(next);
        onValue(next);
      }}
      {...props}
    />
  );
}

describe('parseTypedDateTime', () => {
  it('reads the usual forms and refuses unfinished or impossible ones', () => {
    expect(parseTypedDateTime('2026-12-06T15:30')).toBe('2026-12-06T15:30');
    expect(parseTypedDateTime('06/12/2026, 03:30 PM')).toBe('2026-12-06T15:30');
    expect(parseTypedDateTime('06 Dec 2026 12:05 am')).toBe('2026-12-06T00:05');
    for (const bad of ['2026-12-06', '2026-12-06T15:3', '06/12/2026, 13:30 PM', '31/02/2026 10:00', '']) expect(parseTypedDateTime(bad)).toBe('');
  });
});

describe('DateTimePicker', () => {
  it('updates after the day and the time, and closes once both are chosen', async () => {
    const user = userEvent.setup();
    const onValue = vi.fn();
    render(<Box initial="2026-12-01T10:00" onValue={onValue} />);
    await user.click(screen.getByRole('textbox', { name: 'When' }));
    const popup = await screen.findByRole('tooltip');
    await user.click(within(popup).getByRole('button', { name: /^(0?6 Dec 2026|06\/12\/2026)$/ }));
    expect(onValue).toHaveBeenLastCalledWith('2026-12-06T10:00');
    await user.click(within(popup).getByRole('button', { name: '03:30 PM' }));
    expect(onValue).toHaveBeenLastCalledWith('2026-12-06T15:30');
    await waitFor(() => expect(screen.queryByRole('tooltip')).not.toBeInTheDocument());
    expect(screen.getByRole('textbox', { name: 'When' }).value).toContain('03:30 PM');
  });

  it('asks for the day first and blocks times before the earliest moment', async () => {
    const user = userEvent.setup();
    render(<Box min="2026-12-06T15:00" />);
    await user.click(screen.getByRole('textbox', { name: 'When' }));
    const popup = await screen.findByRole('tooltip');
    expect(within(popup).getByText('Pick a date first')).toBeInTheDocument();
    expect(within(popup).getByRole('button', { name: '03:30 PM' })).toBeDisabled();
  });
});
