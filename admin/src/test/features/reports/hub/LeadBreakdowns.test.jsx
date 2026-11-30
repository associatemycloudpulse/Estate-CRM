import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { ReasonRanking, SourceTable } from '@/features/reports/hub/LeadBreakdowns';

const sources = [
  { key: 'a', name: 'Website', count: 9 },
  { key: 'b', name: 'Facebook', count: 5 },
  { key: 'c', name: 'Referral', count: 1 },
];
const reasons = [
  { key: 'p', name: 'Price', count: 3 },
  { key: 'l', name: 'Location', count: 2 },
];
const rows = () => within(screen.getByRole('table', { name: 'Leads by source' })).getAllByRole('rowheader').map((c) => c.textContent);
const row = (name) => screen.getByText(name).closest('.rh-drag');

beforeEach(() => window.localStorage.clear());

describe('rearranging a breakdown card', () => {
  it('moves an item by drag and drop, remembers it, and can be reset', () => {
    const view = render(<SourceTable title="Leads by source" items={sources} />);
    fireEvent.dragStart(row('Referral'));
    fireEvent.dragOver(row('Website'));
    fireEvent.drop(row('Website'));
    expect(rows()).toEqual(['Referral', 'Website', 'Facebook']);
    view.unmount();
    render(<SourceTable title="Leads by source" items={sources} />);
    expect(rows()).toEqual(['Referral', 'Website', 'Facebook']);
    fireEvent.click(screen.getByRole('button', { name: 'Reset the order of Leads by source' }));
    expect(rows()).toEqual(['Website', 'Facebook', 'Referral']);
  });

  it('moves an item with Alt and the arrow keys', () => {
    render(<SourceTable title="Leads by source" items={sources} />);
    fireEvent.keyDown(row('Website'), { key: 'ArrowDown', altKey: true });
    expect(rows()).toEqual(['Facebook', 'Website', 'Referral']);
  });

  it('refuses an item dragged from another card', () => {
    render(
      <>
        <SourceTable title="Leads by source" items={sources} />
        <ReasonRanking title="Why leads were lost" items={reasons} total={5} />
      </>,
    );
    fireEvent.dragStart(row('Price'));
    fireEvent.drop(row('Referral'));
    expect(rows()).toEqual(['Website', 'Facebook', 'Referral']);
  });
});
