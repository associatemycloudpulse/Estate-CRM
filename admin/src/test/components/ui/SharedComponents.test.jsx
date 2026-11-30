import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api/http';
import { ConfirmDialog, DataTable, Input, Select } from '@/components/ui';

describe('ConfirmDialog', () => {
  it('runs the action, then closes', async () => {
    const onConfirm = vi.fn().mockResolvedValue();
    const onClose = vi.fn();
    render(<ConfirmDialog title="Delete template?" description="This cannot be undone." confirmText="Delete" danger onConfirm={onConfirm} onClose={onClose} />);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('This cannot be undone.')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(onConfirm).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it('stays open and shows the error when the action fails', async () => {
    const onConfirm = vi.fn().mockRejectedValue(new ApiError('Template is in use', { status: 409 }));
    const onClose = vi.fn();
    render(<ConfirmDialog title="Delete?" confirmText="Delete" onConfirm={onConfirm} onClose={onClose} />);
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Template is in use');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('can be cancelled without running the action, and clears an old error on retry', async () => {
    const onConfirm = vi.fn().mockRejectedValueOnce(new Error('first failure')).mockResolvedValueOnce();
    const onClose = vi.fn();
    render(<ConfirmDialog title="Sure?" onConfirm={onConfirm} onClose={onClose} />);
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }));
    expect(await screen.findByText('first failure')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(screen.queryByText('first failure')).not.toBeInTheDocument();
  });

  it('renders nothing while closed', () => {
    render(<ConfirmDialog open={false} title="Hidden" onConfirm={vi.fn()} onClose={vi.fn()} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('Cancel does not call onConfirm', async () => {
    const onConfirm = vi.fn();
    const onClose = vi.fn();
    render(<ConfirmDialog title="Sure?" onConfirm={onConfirm} onClose={onClose} />);
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalled();
    expect(onConfirm).not.toHaveBeenCalled();
  });
});

describe('Input and Select', () => {
  it('labels the input, announces the error and passes props through', async () => {
    const onChange = vi.fn();
    render(<Input label="Email" required type="email" error="Enter a valid email" onChange={onChange} />);
    const field = screen.getByLabelText(/Email/);
    expect(field).toHaveAttribute('type', 'email');
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a valid email');
    await userEvent.type(field, 'a');
    expect(onChange).toHaveBeenCalled();
  });

  it('shows help text and an optional marker', () => {
    render(<Input label="Nickname" optional help="Shown on your profile" />);
    expect(screen.getByText('(optional)')).toBeInTheDocument();
    expect(screen.getByText('Shown on your profile')).toBeInTheDocument();
  });

  it('builds a select from options and a placeholder, accepting plain strings', async () => {
    function Harness() {
      const [value, setValue] = useState('');
      return (
        <Select
          label="Channel"
          placeholder="Choose…"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          options={[{ value: 'whatsapp', label: 'WhatsApp' }, { value: 'email', label: 'Email', disabled: true }, 'sms']}
        />
      );
    }
    render(<Harness />);
    const select = screen.getByLabelText('Channel');
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['Choose…', 'WhatsApp', 'Email', 'sms']);
    expect(within(select).getByRole('option', { name: 'Email' })).toBeDisabled();
    await userEvent.selectOptions(select, 'whatsapp');
    expect(select).toHaveValue('whatsapp');
  });

  it('shows a select error', () => {
    render(<Select label="Stage" options={['a']} error="Pick a stage" />);
    expect(screen.getByLabelText('Stage')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent('Pick a stage');
  });
});

describe('DataTable', () => {
  const columns = [
    { key: 'name', header: 'Name', sortable: true },
    { key: 'city', header: 'City' },
    { key: 'total', header: 'Total', align: 'end', render: (r) => `₹${r.total}` },
  ];
  const rows = [
    { id: '1', name: 'Anita', city: 'Pune', total: 10 },
    { id: '2', name: 'Bharat', city: null, total: 20 },
  ];

  it('renders headers, cells, custom renderers and a dash for missing values', () => {
    render(<DataTable columns={columns} rows={rows} caption="Leads" />);
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Name', 'City', 'Total']);
    expect(screen.getByText('₹20')).toHaveClass('crm-end');
    expect(within(screen.getAllByRole('row')[2]).getByText('—')).toBeInTheDocument();
  });

  it('is a normal page-length table by default, and scrolls inside a fixed height when maxHeight is given', () => {
    const a = render(<DataTable columns={columns} rows={rows} caption="Leads" />);
    expect(a.container.querySelector('.table-responsive')).not.toHaveClass('crm-table-scroll');
    expect(a.container.querySelector('.table-responsive')).not.toHaveAttribute('style');
    a.unmount();
    const b = render(<DataTable columns={columns} rows={rows} caption="Leads" maxHeight="20rem" />);
    const box = screen.getByRole('region', { name: 'Leads' });
    expect(box).toHaveClass('table-responsive', 'crm-table-scroll');
    expect(box).toHaveStyle({ maxHeight: '20rem' });
    expect(box).toHaveAttribute('tabindex', '0'); // keyboard users can scroll it
    b.unmount();
  });

  it('shows loading, empty and error states instead of the table', () => {
    const a = render(<DataTable columns={columns} rows={undefined} loading loadingLabel="Loading leads" />);
    expect(screen.getByRole('status', { name: /loading leads/i })).toBeInTheDocument();
    a.unmount();
    const b = render(<DataTable columns={columns} rows={[]} emptyTitle="No leads" emptyDescription="Add one." />);
    expect(screen.getByText('No leads')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    b.unmount();
    const onRetry = vi.fn();
    render(<DataTable columns={columns} rows={[]} error={new ApiError('boom', { status: 500 })} onRetry={onRetry} />);
    expect(screen.getByRole('button', { name: /try again|retry/i })).toBeInTheDocument();
  });

  it('shows the forbidden state for a 403', () => {
    render(<DataTable columns={columns} rows={[]} error={new ApiError('no', { status: 403 })} />);
    expect(screen.getByText('You do not have access')).toBeInTheDocument();
  });

  it('sorts through the API: ascending first, then descending, and only sortable headers are buttons', async () => {
    const onSortChange = vi.fn();
    const a = render(<DataTable columns={columns} rows={rows} sort="-createdAt" onSortChange={onSortChange} />);
    expect(screen.queryByRole('button', { name: 'City' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Name' }));
    expect(onSortChange).toHaveBeenLastCalledWith('name');
    a.unmount();
    const b = render(<DataTable columns={columns} rows={rows} sort="name" onSortChange={onSortChange} />);
    expect(screen.getByRole('columnheader', { name: 'Name' })).toHaveAttribute('aria-sort', 'ascending');
    await userEvent.click(screen.getByRole('button', { name: 'Name' }));
    expect(onSortChange).toHaveBeenLastCalledWith('-name');
    b.unmount();
    render(<DataTable columns={columns} rows={rows} sort="-name" onSortChange={onSortChange} />);
    expect(screen.getByRole('columnheader', { name: 'Name' })).toHaveAttribute('aria-sort', 'descending');
  });

  it('opens a row on click or Enter when onRowClick is given', async () => {
    const onRowClick = vi.fn();
    render(<DataTable columns={columns} rows={rows} onRowClick={onRowClick} />);
    const row = screen.getByText('Anita').closest('tr');
    await userEvent.click(row);
    expect(onRowClick).toHaveBeenCalledWith(rows[0]);
    row.focus();
    await userEvent.keyboard('{Enter}');
    expect(onRowClick).toHaveBeenCalledTimes(2);
  });

  it('uses a custom row key', () => {
    render(<DataTable columns={[{ key: 'code', header: 'Code' }]} rows={[{ code: 'A' }, { code: 'B' }]} rowKey={(r) => r.code} />);
    expect(screen.getAllByRole('row')).toHaveLength(3);
  });
});
