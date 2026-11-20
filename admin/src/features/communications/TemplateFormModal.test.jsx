import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '@/test/render';
import { PLACEHOLDERS, SAMPLE_VALUES, TemplateFormModal, fillSample } from './components/TemplateFormModal';

describe('TemplateFormModal', () => {
  it('has an example value for every placeholder, so the preview never shows a raw {{tag}}', () => {
    expect(Object.keys(SAMPLE_VALUES).sort()).toEqual([...PLACEHOLDERS].sort());
    expect(fillSample('Hi {{firstName}}, visit {{ project }} on {{siteVisitDate}}')).toBe('Hi Riya, visit Green Valley Residency on 22 Nov 2026, 11:00 am');
    expect(fillSample('{{unknown}}')).toBe('{{unknown}}'); // the server rejects this when saving
  });

  it('previews the message with example values as the agent types, and explains where record values come from', async () => {
    renderWithProviders(<TemplateFormModal onClose={vi.fn()} onSubmit={vi.fn()} />);
    expect(screen.queryByLabelText('Preview')).not.toBeInTheDocument();
    await userEvent.click(screen.getByLabelText(/Message/));
    await userEvent.paste('Hello {{firstName}}, booking {{bookingId}} is due {{paymentDueDate}}.');
    const preview = screen.getByLabelText('Preview');
    expect(preview).toHaveTextContent('Hello Riya, booking BK-000045 is due 5 Dec 2026.');
    expect(screen.getByText(/read from the lead.s visit, booking or payments/)).toBeInTheDocument();
  });
});
