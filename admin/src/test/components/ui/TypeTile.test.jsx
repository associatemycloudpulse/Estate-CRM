import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { TypeTile } from '@/components/ui/TypeTile';

describe('TypeTile', () => {
  it('is an image with a name when a title is given, so the written type word is not needed beside it', () => {
    render(<TypeTile type="call" title="Call" />);
    const tile = screen.getByRole('img', { name: 'Call' });
    expect(tile).toHaveAttribute('title', 'Call'); // shown on hover too
  });

  it('is hidden from screen readers when it has no title (decoration only)', () => {
    const { container } = render(<TypeTile type="call" />);
    expect(container.firstChild).toHaveAttribute('aria-hidden', 'true');
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });
});
