import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { StatCard } from '@/components/ui';
import { DonutChart, FunnelChart } from '@/components/charts/Charts';

describe('FunnelChart', () => {
  const items = [
    { key: 'new', name: 'New', count: 20, color: '#64748b' },
    { key: 'contacted', name: 'Contacted', count: 10 },
    { key: 'won', name: 'Won', count: 2 },
  ];

  it('draws one band per stage and lists every number beside it', () => {
    const { container } = render(<FunnelChart title="Open leads by stage" items={items} />);
    expect(container.querySelectorAll('polygon')).toHaveLength(3);
    const list = screen.getByRole('list', { name: 'Open leads by stage' });
    expect(within(list).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['New20', 'Contacted10', 'Won2']);
    expect(screen.getByRole('img', { name: /New 20, Contacted 10, Won 2/ })).toBeInTheDocument();
  });

  it('narrows each band with its count but never below a readable width', () => {
    const { container } = render(<FunnelChart title="t" items={items} />);
    const widths = [...container.querySelectorAll('polygon')].map((p) => {
      const [first, second] = p.getAttribute('points').split(' ').map((pt) => Number(pt.split(',')[0]));
      return second - first;
    });
    expect(widths[0]).toBe(100);
    expect(widths[1]).toBe(50);
    expect(widths[2]).toBeGreaterThanOrEqual(14); // 2 of 20 would be 10%, held at the minimum
  });

  it('lights up the band and row under the cursor or focus and fades the rest, like the donut', async () => {
    const { container } = render(<FunnelChart title="Pipeline" items={items} />);
    const bands = container.querySelectorAll('polygon');
    const rows = screen.getAllByRole('listitem');
    expect(container.querySelector('.crm-funnel')).not.toHaveClass('has-active');
    await userEvent.hover(bands[1]);
    expect(container.querySelector('.crm-funnel')).toHaveClass('has-active');
    expect(bands[1]).toHaveClass('is-active');
    expect(bands[0]).not.toHaveClass('is-active');
    expect(rows[1]).toHaveClass('is-active');
    await userEvent.unhover(bands[1]);
    expect(container.querySelector('.crm-funnel')).not.toHaveClass('has-active');
    act(() => rows[2].focus());
    expect(bands[2]).toHaveClass('is-active');
  });

  it('adds a subtitle and, when asked, how much of the stage before carries on', () => {
    render(<FunnelChart title="Sales pipeline" subtitle="Reached each stage" items={items} showSteps />);
    expect(screen.getByText('Reached each stage')).toBeInTheDocument();
    expect(screen.getByText('50% of New')).toBeInTheDocument();
    expect(screen.getByText('20% of Contacted')).toBeInTheDocument();
    expect(screen.queryByText(/of New/, { selector: 'li:first-child *' })).not.toBeInTheDocument(); // the first stage has nothing before it
  });

  it('shows the empty text when there is nothing to chart', () => {
    render(<FunnelChart title="t" items={[{ key: 'a', name: 'A', count: 0 }]} emptyText="No open leads." />);
    expect(screen.getByText('No open leads.')).toBeInTheDocument();
  });
});

describe('DonutChart', () => {
  it('shows the total in the middle and each share in the legend', () => {
    render(<DonutChart title="By source" items={[{ name: 'Website', count: 3 }, { name: 'Facebook', count: 1 }]} totalLabel="Open leads" />);
    expect(screen.getByText('4')).toBeInTheDocument();
    expect(screen.getByText('Open leads')).toBeInTheDocument();
    const legend = screen.getByRole('list', { name: 'By source' });
    expect(legend).toHaveTextContent('Website3(75%)');
    expect(legend).toHaveTextContent('Facebook1(25%)');
  });

  it('places the slices one after another around the ring', () => {
    const { container } = render(<DonutChart title="t" items={[{ name: 'A', count: 3 }, { name: 'B', count: 1 }]} />);
    const slices = [...container.querySelectorAll('circle')].slice(1); // the first circle is the grey track
    expect(slices[0].getAttribute('stroke-dasharray')).toBe('75 25');
    expect(slices[0].getAttribute('stroke-dashoffset')).toBe('25');
    expect(slices[1].getAttribute('stroke-dasharray')).toBe('25 75');
    expect(slices[1].getAttribute('stroke-dashoffset')).toBe('-50'); // starts where A ended (75%), measured from 12 o'clock
  });

  it('shows the empty text for zero totals', () => {
    render(<DonutChart title="t" items={[]} emptyText="Nothing here." />);
    expect(screen.getByText('Nothing here.')).toBeInTheDocument();
  });
});

describe('StatCard layout', () => {
  it('always renders the bottom line so cards with and without a hint have the same structure', () => {
    const { container } = render(
      <>
        <StatCard label="With hint" value="5" hint="Some context" />
        <StatCard label="Without hint" value="6" />
      </>,
    );
    const cards = container.querySelectorAll('.crm-stat-card');
    expect(cards).toHaveLength(2);
    for (const card of cards) {
      expect([...card.children].map((c) => c.className.split(' ')[0] || c.tagName)).toHaveLength(3); // label row, value, meta
      expect(card.querySelector('.crm-stat-card__meta')).not.toBeNull();
    }
  });

  it('carries its tone so the whole card is tinted', () => {
    const { container } = render(<StatCard label="Overdue" value="1" tone="danger" />);
    expect(container.querySelector('.crm-stat-card')).toHaveAttribute('data-tone', 'danger');
  });
});
