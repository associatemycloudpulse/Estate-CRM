import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Pagination } from '@/components/ui/Pagination';

describe('Pagination', () => {
  it('renders nothing for an empty result', () => {
    const { container } = render(<Pagination meta={{ page: 1, limit: 10, total: 0, totalPages: 1 }} onPageChange={() => {}} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows the range and navigates', async () => {
    const onPageChange = vi.fn();
    render(<Pagination meta={{ page: 2, limit: 10, total: 35, totalPages: 4 }} onPageChange={onPageChange} />);
    expect(screen.getByText('Showing 11–20 of 35')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(onPageChange).toHaveBeenCalledWith(3);
    await userEvent.click(screen.getByRole('button', { name: 'Previous page' }));
    expect(onPageChange).toHaveBeenCalledWith(1);
  });

  it('disables previous on the first page and next on the last', () => {
    const { rerender } = render(<Pagination meta={{ page: 1, limit: 10, total: 25, totalPages: 3 }} onPageChange={() => {}} />);
    // React Bootstrap renders a disabled item as a non-interactive <span> inside li.disabled.
    expect(screen.getByLabelText('Previous page').closest('li')).toHaveClass('disabled');
    expect(screen.getByLabelText('Next page').closest('li')).not.toHaveClass('disabled');
    rerender(<Pagination meta={{ page: 3, limit: 10, total: 25, totalPages: 3 }} onPageChange={() => {}} />);
    expect(screen.getByLabelText('Next page').closest('li')).toHaveClass('disabled');
  });
});
