import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { PLACEHOLDER_GROUPS } from '@/features/communications/placeholders';
import { renderWithProviders } from '@/test/render';
import { PLACEHOLDERS, SAMPLE_VALUES, TemplateFormModal, fillSample } from '@/features/communications/components/TemplateFormModal';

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
    expect(screen.getByText(/Visit, booking and payment variables are populated from the lead.s related records\. If a required record is unavailable, message sending is skipped\./)).toBeInTheDocument();
  });

  it('groups every supported placeholder exactly once, without renaming any', () => {
    const grouped = PLACEHOLDER_GROUPS.flatMap((g) => g.keys);
    expect([...grouped].sort()).toEqual([...PLACEHOLDERS].sort());
    expect(PLACEHOLDER_GROUPS.map((g) => g.label)).toEqual(['Lead Information', 'Company & Assignment', 'Property Information', 'Visit & Payment']);
  });

  it('inserts a clicked placeholder at the cursor, not at the end', async () => {
    renderWithProviders(<TemplateFormModal onClose={vi.fn()} onSubmit={vi.fn()} />);
    const message = screen.getByLabelText(/Message/);
    await userEvent.type(message, 'Hello , welcome');
    message.setSelectionRange(6, 6); // right after "Hello "
    await userEvent.click(screen.getByRole('button', { name: 'Insert {{firstName}}' }));
    expect(message).toHaveValue('Hello {{firstName}}, welcome');
  });

  it('warns about an unknown placeholder, leaves it as typed, and does not save', async () => {
    const onSubmit = vi.fn();
    renderWithProviders(<TemplateFormModal onClose={vi.fn()} onSubmit={onSubmit} />);
    await userEvent.type(screen.getByLabelText(/^Name/), 'Greeting');
    await userEvent.click(screen.getByLabelText(/Message/));
    await userEvent.paste('Hi {{nme}}');
    expect(screen.getByRole('alert')).toHaveTextContent('Unknown placeholder: {{nme}}');
    expect(screen.getByLabelText(/Message/)).toHaveValue('Hi {{nme}}');
    await userEvent.click(screen.getByRole('button', { name: 'Create template' }));
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('offers the email designer in its own section, and keeps the channel locked when editing', async () => {
    renderWithProviders(<TemplateFormModal template={{ id: 't1', name: 'Visit', channel: 'email', subject: 'Hello', body: 'Hi', active: true }} onClose={vi.fn()} onSubmit={vi.fn()} />);
    expect(screen.getByLabelText('Channel')).toBeDisabled();
    expect(screen.getByText('Create a branded email with your company logo, colors, images and buttons.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /design this email/i })).toBeInTheDocument();
    expect(screen.getByLabelText('Preview')).toHaveTextContent('Hi');
  });
});
