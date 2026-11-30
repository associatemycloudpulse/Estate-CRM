// The "Assigned to" field: the default and who it resolves to, searching by name, role or team, keyboard choice, and the
// messages when the default cannot be used.
import { useState } from 'react';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '@/test/render';
import { AssigneeSelect } from '@/features/follow-ups/components/AssigneeSelect';

vi.mock('@/features/follow-ups/api/follow-ups.api', () => ({ followUpsApi: { assignees: vi.fn() } }));
const { followUpsApi } = await import('@/features/follow-ups/api/follow-ups.api');

const people = [
  { id: 'u1', name: 'Rahul Sharma', roleName: 'Telecaller', teamName: 'North' },
  { id: 'u2', name: 'Amit Verma', roleName: 'Sales Agent', teamName: 'South' },
];
const chosen = vi.fn();
const submitted = vi.fn((event) => event.preventDefault());

function Harness({ initial = '', ...props }) {
  const [value, setValue] = useState(initial);
  return (
    <form onSubmit={submitted}>
      <AssigneeSelect
        value={value}
        onChange={(next) => {
          chosen(next);
          setValue(next);
        }}
        {...props}
      />
    </form>
  );
}

const field = () => screen.getByRole('combobox', { name: 'Assigned to' });
const optionNames = () => screen.getAllByRole('option').map((o) => o.textContent);

beforeEach(() => {
  vi.clearAllMocks();
  followUpsApi.assignees.mockResolvedValue({ data: people, auto: { ownerId: 'u1', name: 'Rahul Sharma', source: 'lead_owner', problem: null } });
});

describe('AssigneeSelect', () => {
  it('offers the automatic choice first, saying who it goes to, then each person with role and team', async () => {
    renderWithProviders(<Harness leadId="l1" />);
    expect(await screen.findByText('Auto: Lead Owner (if none, assign to me)')).toBeInTheDocument();
    await userEvent.click(field());
    await waitFor(() => expect(optionNames()).toHaveLength(3));
    expect(optionNames()[0]).toContain('Goes to Rahul Sharma');
    expect(optionNames()[1]).toContain('Telecaller · North · Active');
    expect(followUpsApi.assignees).toHaveBeenCalledWith({ leadId: 'l1' });
  });

  it.each([
    ['amit', 'Amit Verma'],
    ['telecaller', 'Rahul Sharma'],
    ['south', 'Amit Verma'],
  ])('finds a person by "%s"', async (text, name) => {
    renderWithProviders(<Harness />);
    await userEvent.type(field(), text);
    await waitFor(() => expect(optionNames()).toEqual([expect.stringContaining(name)]));
  });

  it('says when nobody matches', async () => {
    renderWithProviders(<Harness />);
    await userEvent.type(field(), 'zzz');
    expect(await screen.findByText('No one matches that name, role or team')).toBeInTheDocument();
  });

  it('chooses with the keyboard without sending the form', async () => {
    renderWithProviders(<Harness />);
    await userEvent.click(field());
    await waitFor(() => expect(optionNames()).toHaveLength(3));
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{Enter}');
    expect(chosen).toHaveBeenLastCalledWith('u1');
    expect(submitted).not.toHaveBeenCalled();
    expect(screen.getByText('Rahul Sharma · Telecaller')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(chosen).toHaveBeenLastCalledWith('');
  });

  it('asks for a manual choice when the lead owner cannot take the task, until someone is chosen', async () => {
    const problem = 'The lead owner Neha is inactive. Choose who should do this follow-up';
    followUpsApi.assignees.mockResolvedValue({ data: people, auto: { ownerId: null, name: null, source: 'lead_owner', problem } });
    renderWithProviders(<Harness leadId="l1" />);
    expect(await screen.findByRole('alert')).toHaveTextContent(problem);
    await userEvent.click(field());
    await userEvent.click(await screen.findByRole('option', { name: /Amit Verma/ }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('names a current assignee who can no longer be chosen', async () => {
    renderWithProviders(<Harness initial="u9" current={{ id: 'u9', name: 'Old Hand' }} />);
    expect(await screen.findByText('Old Hand (not available for new tasks)')).toBeInTheDocument();
  });

  it('offers to try again when the list cannot be loaded', async () => {
    followUpsApi.assignees.mockRejectedValue(new Error('offline'));
    renderWithProviders(<Harness />);
    await userEvent.click(field());
    expect(await screen.findByText('Could not load options')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});
