import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PasswordInput } from '@/components/forms/PasswordInput';

describe('PasswordInput', () => {
  it('shows the password only while the eye is held', () => {
    render(<PasswordInput aria-label="pw" defaultValue="secret" />);
    const input = screen.getByLabelText('pw');
    const eye = screen.getByRole('button', { name: /hold to reveal/i });
    expect(input).toHaveAttribute('type', 'password');

    fireEvent.pointerDown(eye);
    expect(input).toHaveAttribute('type', 'text');

    fireEvent.pointerUp(window);
    expect(input).toHaveAttribute('type', 'password');
  });

  it('hides again when the pointer leaves or the key is released', () => {
    render(<PasswordInput aria-label="pw" defaultValue="secret" />);
    const input = screen.getByLabelText('pw');
    const eye = screen.getByRole('button', { name: /hold to reveal/i });

    fireEvent.pointerDown(eye);
    fireEvent.pointerLeave(eye);
    expect(input).toHaveAttribute('type', 'password');

    fireEvent.keyDown(eye, { key: ' ' });
    expect(input).toHaveAttribute('type', 'text');
    fireEvent.keyUp(eye, { key: ' ' });
    expect(input).toHaveAttribute('type', 'password');
  });
});
