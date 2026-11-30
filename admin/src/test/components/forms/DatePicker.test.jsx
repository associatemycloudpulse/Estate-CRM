import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { DatePicker, parseTypedDate } from '@/components/forms/DatePicker';

function Harness({ initial = '', ...props }) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <DatePicker aria-label="When" value={value} onChange={setValue} {...props} />
      <output data-testid="value">{value}</output>
    </>
  );
}

describe('DatePicker', () => {
  it('reads the ways people type a date and refuses impossible or half-typed ones', () => {
    for (const text of ['2026-12-01', '01/12/2026', '1-12-2026', '01 Dec 2026']) expect(parseTypedDate(text)).toBe('2026-12-01');
    for (const text of ['', '2026-12', '31/02/2026', '01 Xyz 2026']) expect(parseTypedDate(text)).toBe('');
  });

  it('shows the days as soon as a month and year are chosen, and picks one', async () => {
    render(<Harness initial="2026-11-26" min="2026-11-26" />);
    await userEvent.click(screen.getByRole('button', { name: 'Open calendar' }));
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Year' }), '2027');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Month' }), 'February');
    await userEvent.click(screen.getByRole('button', { name: /^15 Feb.* 2027$/ }));
    expect(screen.getByTestId('value')).toHaveTextContent('2027-02-15');
    expect(screen.queryByRole('combobox', { name: 'Month' })).not.toBeInTheDocument();
  });

  it('does not allow a day before the earliest date', async () => {
    render(<Harness initial="2026-11-26" min="2026-11-26" />);
    await userEvent.click(screen.getByRole('button', { name: 'Open calendar' }));
    expect(screen.getByRole('button', { name: /^25 Nov.* 2026$/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /^26 Nov.* 2026$/ })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Previous month' })).toBeDisabled();
    expect(screen.queryByRole('option', { name: '2025' })).not.toBeInTheDocument();
  });
});
