import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { LazyMount } from '@/components/ui/LazyMount';

describe('LazyMount', () => {
  it('mounts children immediately in the test environment', () => {
    render(
      <LazyMount fallback={<span>Waiting</span>}>
        <span>Ready content</span>
      </LazyMount>,
    );
    expect(screen.getByText('Ready content')).toBeInTheDocument();
    expect(screen.queryByText('Waiting')).not.toBeInTheDocument();
  });
});
