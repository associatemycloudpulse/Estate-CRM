// Safety net for "nothing blank may be saved": every create/edit form is submitted empty (and with only spaces)
// and must show a message instead of calling its save function.
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ReasonModal } from '@/components/forms/ReasonModal';
import { BookingFormModal } from '@/features/bookings/components/BookingFormModal';
import { CancellationRequestModal } from '@/features/bookings/components/CancellationRequestModal';
import { FollowUpFormModal } from '@/features/follow-ups/components/FollowUpFormModal';
import { AssignModal } from '@/features/leads/components/AssignModal';
import { ChangeStageModal } from '@/features/leads/components/ChangeStageModal';
import { LeadForm } from '@/features/leads/components/LeadForm';
import { InstalmentModal } from '@/features/payments/components/InstalmentModal';
import { TransactionModal } from '@/features/payments/components/TransactionModal';
import { ProjectFormModal } from '@/features/projects/components/ProjectFormModal';
import { PropertyFormModal } from '@/features/properties/components/PropertyFormModal';
import { VisitFormModal } from '@/features/site-visits/components/VisitFormModal';
import { TeamFormModal } from '@/features/teams/components/TeamFormModal';
import { ResetPasswordModal } from '@/features/users/components/ResetPasswordModal';
import { UserFormModal } from '@/features/users/components/UserFormModal';
import { lead, lookups } from '@/test/fixtures';
import { booking, instalment } from '@/test/fixtures2';
import { renderWithProviders } from '@/test/render';

const noop = () => {};

/** The button that saves: the last one in the dialog that is not Cancel / Close. */
function saveButton(scope) {
  const buttons = within(scope).getAllByRole('button').filter((b) => !/cancel|close|back/i.test(b.getAttribute('aria-label') ?? b.textContent));
  return buttons.at(-1);
}

const hasMessage = (scope) => scope.querySelector('.invalid-feedback, [role="alert"], .is-invalid') !== null;

async function submitAndExpectBlocked(ui, onSubmit, { container } = {}) {
  renderWithProviders(ui);
  const scope = container ?? (await screen.findByRole('dialog'));
  await userEvent.click(saveButton(scope));
  expect(onSubmit).not.toHaveBeenCalled();
  expect(hasMessage(scope)).toBe(true);
  return scope;
}

/** Fills the first text box with only spaces and saves again: spaces are not a value either. */
async function thenSpacesOnly(scope, onSubmit) {
  // The first text-like field (a password box is not a 'textbox' role, so look at the inputs themselves).
  const box = scope.querySelector('input:not([type=hidden]):not([type=checkbox]):not([type=radio]), textarea');
  await userEvent.type(box, '     ');
  await userEvent.click(saveButton(scope));
  expect(onSubmit).not.toHaveBeenCalled();
}

const BLANK_FORMS = [
  ['Team', (onSubmit) => <TeamFormModal onClose={noop} onSubmit={onSubmit} />],
  ['Project', (onSubmit) => <ProjectFormModal onClose={noop} onSubmit={onSubmit} />],
  ['Property', (onSubmit) => <PropertyFormModal projects={[{ id: 'p1', name: 'Green Valley' }]} onClose={noop} onSubmit={onSubmit} />],
  ['User', (onSubmit) => <UserFormModal roles={[{ id: 'r1', name: 'Agent' }]} teams={[]} onClose={noop} onSubmit={onSubmit} />],
  ['Reset password', (onSubmit) => <ResetPasswordModal user={{ name: 'Asha' }} onClose={noop} onSubmit={onSubmit} />],
  ['Reason', (onSubmit) => <ReasonModal title="Cancel booking" onClose={noop} onSubmit={onSubmit} />],
  ['Assign lead', (onSubmit) => <AssignModal title="Assign" owners={[{ id: 'u1', name: 'Meera' }]} onClose={noop} onSubmit={onSubmit} />],
  ['Instalment', (onSubmit) => <InstalmentModal remainingMinor={100_000_000} onClose={noop} onSubmit={onSubmit} />],
  ['Cancellation request', (onSubmit) => <CancellationRequestModal booking={booking()} onClose={noop} onSubmit={onSubmit} />],
  ['Follow-up', (onSubmit) => <FollowUpFormModal owners={[{ id: 'u1', name: 'Meera' }]} onClose={noop} onSubmit={onSubmit} />],
  ['Site visit', (onSubmit) => <VisitFormModal lead={null} owners={[{ id: 'u1', name: 'Meera' }]} onClose={noop} onSubmit={onSubmit} />],
  ['Booking', (onSubmit) => <BookingFormModal onClose={noop} onSubmit={onSubmit} />],
];

describe('forms refuse blank input', () => {
  it.each(BLANK_FORMS)('%s form: empty save is blocked with a message', async (_name, build) => {
    const onSubmit = vi.fn();
    await submitAndExpectBlocked(build(onSubmit), onSubmit);
  });

  it.each(['Team', 'Project', 'Property', 'User', 'Reset password', 'Reason'].map((n) => BLANK_FORMS.find(([name]) => name === n)))(
    '%s form: spaces-only is blocked too',
    async (_name, build) => {
      const onSubmit = vi.fn();
      const scope = await submitAndExpectBlocked(build(onSubmit), onSubmit);
      await thenSpacesOnly(scope, onSubmit);
    },
  );

  it('Lead form: the required fields must be filled before it saves', async () => {
    const onSubmit = vi.fn();
    const { container } = renderWithProviders(<LeadForm mode="create" lookups={lookups} owners={[]} onSubmit={onSubmit} onCancel={noop} submitText="Create lead" />);
    await userEvent.click(screen.getByRole('button', { name: 'Create lead' }));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(hasMessage(container)).toBe(true);
  });

  it('Lead form: a spaces-only name is not a name', async () => {
    const onSubmit = vi.fn();
    const { container } = renderWithProviders(<LeadForm mode="create" lookups={lookups} owners={[]} onSubmit={onSubmit} onCancel={noop} submitText="Create lead" />);
    await userEvent.type(screen.getByLabelText(/customer name/i), '     ');
    await userEvent.click(screen.getByRole('button', { name: 'Create lead' }));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(hasMessage(container)).toBe(true);
  });

  it('Payment form: clearing the prefilled amount blocks the save', async () => {
    const onSubmit = vi.fn();
    renderWithProviders(<TransactionModal instalment={instalment()} onClose={noop} onSubmit={onSubmit} />);
    const dialog = await screen.findByRole('dialog');
    await userEvent.clear(within(dialog).getByLabelText(/^amount/i));
    await userEvent.click(saveButton(dialog));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(hasMessage(dialog)).toBe(true);
  });

  it('Move to Lost: a lost reason must be chosen', async () => {
    const onSubmit = vi.fn();
    renderWithProviders(<ChangeStageModal lead={lead()} lookups={lookups} initialStageKey="lost" onClose={noop} onSubmit={onSubmit} />);
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(saveButton(dialog));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(hasMessage(dialog)).toBe(true);
  });
});
