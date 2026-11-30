// Duplicate follow-ups on screen: one request per submit, and a warning that links to the existing task.
import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Modal } from '@/components/ui';
import { ApiError } from '@/lib/api/http';
import { renderWithProviders } from '@/test/render';
import { FollowUpFormPage } from '@/pages/follow-ups/FollowUpFormPage';

vi.mock('@/features/follow-ups/api/follow-ups.api', () => ({
  followUpsApi: { create: vi.fn(), update: vi.fn(), get: vi.fn(), assignees: vi.fn() },
}));
const { followUpsApi } = await import('@/features/follow-ups/api/follow-ups.api');

const duplicate = (details) =>
  new ApiError('This follow-up already exists for the same date and time.', { status: 409, code: 'DUPLICATE_FOLLOWUP', details });

async function fillGeneralTask() {
  await userEvent.selectOptions(await screen.findByLabelText('Task type'), 'task');
  await userEvent.type(screen.getByLabelText(/Task title/), 'Prepare the brochure');
}

beforeEach(() => {
  vi.clearAllMocks();
  followUpsApi.assignees.mockResolvedValue({ data: [] });
});

describe('duplicate follow-ups', () => {
  it('sends one request when the task form is submitted twice at once', async () => {
    followUpsApi.create.mockReturnValue(new Promise(() => {}));
    renderWithProviders(<FollowUpFormPage mode="create" />);
    await fillGeneralTask();
    const form = screen.getByRole('button', { name: 'Create task' }).closest('form');
    fireEvent.submit(form);
    fireEvent.submit(form);
    await waitFor(() => expect(followUpsApi.create).toHaveBeenCalled());
    expect(followUpsApi.create).toHaveBeenCalledTimes(1);
  });

  it('sends one request when a dialog is double-clicked', async () => {
    const onSubmit = vi.fn(() => new Promise(() => {}));
    renderWithProviders(
      <Modal open title="New follow-up" onClose={() => {}} onSubmit={onSubmit} submitText="Schedule">
        <p>Fields</p>
      </Modal>,
    );
    await userEvent.dblClick(screen.getByRole('button', { name: 'Schedule' }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('warns and links to the existing task, and can be submitted again', async () => {
    followUpsApi.create.mockRejectedValue(duplicate({ existingFollowUpId: 'f9' }));
    renderWithProviders(<FollowUpFormPage mode="create" />);
    await fillGeneralTask();
    await userEvent.click(screen.getByRole('button', { name: 'Create task' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('already exists');
    expect(screen.getByRole('link', { name: 'Open the existing task' })).toHaveAttribute('href', '/follow-ups/f9');
    await userEvent.click(screen.getByRole('button', { name: 'Create task' }));
    await waitFor(() => expect(followUpsApi.create).toHaveBeenCalledTimes(2));
  });

  it('shows the warning without a link when the task cannot be opened', async () => {
    followUpsApi.create.mockRejectedValue(duplicate());
    renderWithProviders(<FollowUpFormPage mode="create" />);
    await fillGeneralTask();
    await userEvent.click(screen.getByRole('button', { name: 'Create task' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('already exists');
    expect(screen.queryByRole('link', { name: 'Open the existing task' })).not.toBeInTheDocument();
  });
});
