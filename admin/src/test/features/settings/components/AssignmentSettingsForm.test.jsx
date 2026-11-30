import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '@/test/render';
import { AssignmentSettingsForm } from '@/features/settings/components/AssignmentSettingsForm';

const settings = (rules = {}) => ({
  assignment: { mode: 'manual', responseTargetMinutes: 60, acceptanceRequired: false, rules: { matchTeam: false, matchTerritory: false, matchProject: false, ...rules } },
  followUp: { defaultReminderMinutesBefore: 30, escalationAfterOverdueCount: 3 },
  booking: { reservationHoldHours: 48, discountApprovalThresholdPercent: 5 },
});

describe('AssignmentSettingsForm rules', () => {
  it('switches between manual and automatic mode and saves the eligibility rules', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    renderWithProviders(<AssignmentSettingsForm settings={settings({ matchTerritory: true })} canManage onSave={onSave} />);
    expect(screen.getByLabelText(/match the lead's city/i)).toBeChecked();
    expect(screen.getByLabelText(/goes only to that team/i)).not.toBeChecked();

    await userEvent.selectOptions(screen.getByLabelText('Assignment mode'), 'automatic');
    await userEvent.click(screen.getByLabelText(/goes only to that team/i));
    await userEvent.click(screen.getByLabelText(/prefer agents assigned to the project/i));
    await userEvent.click(screen.getByRole('button', { name: /save/i }));

    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0][0].assignment).toEqual({
      mode: 'automatic',
      responseTargetMinutes: 60,
      acceptanceRequired: false,
      rules: { matchTeam: true, matchTerritory: true, matchProject: true },
    });
  });

  it('is read-only without settings:manage', () => {
    renderWithProviders(<AssignmentSettingsForm settings={settings()} canManage={false} onSave={vi.fn()} />);
    expect(screen.getByLabelText(/goes only to that team/i)).toBeDisabled();
    expect(screen.getByLabelText('Assignment mode')).toBeDisabled();
  });

  it('copes with settings from an older server that has no rules yet', () => {
    const old = settings();
    delete old.assignment.rules;
    renderWithProviders(<AssignmentSettingsForm settings={old} canManage onSave={vi.fn()} />);
    expect(screen.getByLabelText(/goes only to that team/i)).not.toBeChecked();
  });
});
