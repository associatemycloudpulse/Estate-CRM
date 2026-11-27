import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BranchesPanel } from '@/features/settings/components/BranchesPanel';
import { CompanyLogoCard } from '@/features/settings/components/CompanyProfileExtras';
import { CrmOptionsPanel } from '@/features/settings/components/CrmOptionsPanel';
import { CustomFieldsPanel } from '@/features/settings/components/CustomFieldsPanel';
import { FilesPanel } from '@/features/settings/components/FilesPanel';
import { applyCrmOptions, offered } from '@/features/settings/crmOptions';
import { PROPERTY_TYPES } from '@/features/leads/leadFormat';
import { formatDate } from '@/lib/utils/format';
import { setDateFormat } from '@/lib/utils/dateFormat';
import { renderWithProviders } from '@/test/render';

vi.mock('@/features/settings/api/settings.api', () => ({
  settingsApi: {
    branches: vi.fn(), createBranch: vi.fn(), updateBranch: vi.fn(), deleteBranch: vi.fn(),
    crmOptions: vi.fn(), saveCrmOptions: vi.fn(), customFields: vi.fn(), saveCustomFields: vi.fn(),
    platformLimits: vi.fn(), saveLimits: vi.fn(), storageSummary: vi.fn(), files: vi.fn(), logoBlob: vi.fn(), uploadLogo: vi.fn(), removeLogo: vi.fn(),
  },
}));
const { settingsApi } = await import('@/features/settings/api/settings.api');

const meta = { page: 1, limit: 15, total: 1, totalPages: 1, hasNext: false, hasPrev: false };

beforeEach(() => {
  vi.clearAllMocks();
  setDateFormat('DD MMM YYYY');
});

describe('branches', () => {
  const branch = (over = {}) => ({ id: 'b1', name: 'Pune HQ', code: 'PNQ', city: 'Pune', address: null, phone: null, status: 'active', teamCount: 2, ...over });

  it('lists branches, and a branch with teams cannot be deleted from the list', async () => {
    settingsApi.branches.mockResolvedValue({ data: [branch(), branch({ id: 'b2', name: 'Mumbai', teamCount: 0 })] });
    renderWithProviders(<BranchesPanel canManage />);
    expect(await screen.findByText('Pune HQ')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete Pune HQ' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Delete Mumbai' })).toBeEnabled();
  });

  it('adds a branch', async () => {
    settingsApi.branches.mockResolvedValue({ data: [] });
    settingsApi.createBranch.mockResolvedValue({ data: branch() });
    renderWithProviders(<BranchesPanel canManage />);
    await userEvent.click(await screen.findByRole('button', { name: /add branch/i }));
    await userEvent.type(await screen.findByLabelText(/branch name/i), 'Pune HQ');
    await userEvent.type(screen.getByLabelText(/^city/i), 'Pune');
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Add branch' }));
    await waitFor(() => expect(settingsApi.createBranch).toHaveBeenCalled());
    expect(settingsApi.createBranch.mock.calls[0][0]).toMatchObject({ name: 'Pune HQ', city: 'Pune' });
  });

  it('hides every change control from people who may only view', async () => {
    settingsApi.branches.mockResolvedValue({ data: [branch()] });
    renderWithProviders(<BranchesPanel canManage={false} />);
    await screen.findByText('Pune HQ');
    expect(screen.queryByRole('button', { name: /add branch/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /delete/i })).not.toBeInTheDocument();
  });
});

describe('priorities, property types and task types', () => {
  const data = {
    priorities: [{ key: 'hot', label: 'Hot', color: '#dc2626', active: true }, { key: 'warm', label: 'Warm', color: '#f59e0b', active: true }, { key: 'cold', label: 'Cold', color: '#0ea5e9', active: true }],
    propertyTypes: [{ key: 'apartment', label: 'Apartment', active: true }, { key: 'villa', label: 'Villa', active: true }],
    followUpTypes: [{ key: 'call', label: 'Call', active: true }, { key: 'task', label: 'Task', active: true }],
  };

  it('saves a changed priority name with its fixed key', async () => {
    settingsApi.crmOptions.mockResolvedValue({ data });
    settingsApi.saveCrmOptions.mockResolvedValue({ data });
    renderWithProviders(<CrmOptionsPanel canManage />);
    const input = await screen.findByLabelText('Lead priorities: name for hot');
    await userEvent.clear(input);
    await userEvent.type(input, 'Urgent');
    await userEvent.click(screen.getByRole('button', { name: /save lead priorities/i }));
    await waitFor(() => expect(settingsApi.saveCrmOptions).toHaveBeenCalledWith('priorities', expect.arrayContaining([expect.objectContaining({ key: 'hot', label: 'Urgent' })])));
  });

  it('refuses to switch every property type off', async () => {
    settingsApi.crmOptions.mockResolvedValue({ data });
    renderWithProviders(<CrmOptionsPanel canManage />);
    await screen.findByText('Property types');
    const switches = screen.getAllByLabelText('Offered');
    // the first two belong to property types
    await userEvent.click(switches[0]);
    await userEvent.click(switches[1]);
    await userEvent.click(screen.getByRole('button', { name: /save property types/i }));
    expect(await screen.findByText(/at least one option switched on/i)).toBeInTheDocument();
    expect(settingsApi.saveCrmOptions).not.toHaveBeenCalled();
  });

  it('lays labels over the fixed lists and hides a switched-off type from pickers, except one already chosen', () => {
    applyCrmOptions({ propertyTypes: [{ key: 'apartment', label: 'Flat' }], followUpTypes: [{ key: 'call', label: 'Phone call' }] });
    expect(PROPERTY_TYPES.find(([k]) => k === 'apartment')[1]).toBe('Flat');
    const keys = (kind, keep) => offered(PROPERTY_TYPES, kind, keep).map(([k]) => k);
    expect(keys('property')).toEqual(['apartment']);
    expect(keys('property', 'villa')).toEqual(['apartment', 'villa']);
    applyCrmOptions({ propertyTypes: PROPERTY_TYPES.map(([key]) => ({ key, label: key })), followUpTypes: [{ key: 'call', label: 'Call' }, { key: 'whatsapp', label: 'WhatsApp' }, { key: 'email', label: 'Email' }, { key: 'meeting', label: 'Meeting' }, { key: 'site_visit', label: 'Site visit' }, { key: 'task', label: 'Task' }] });
  });
});

describe('custom fields', () => {
  it('adds a field and sends the definitions, keeping the saved key of existing ones', async () => {
    settingsApi.customFields.mockResolvedValue({ data: [{ key: 'facing', label: 'Facing', type: 'select', options: ['North'], required: true, active: true, order: 0 }] });
    settingsApi.saveCustomFields.mockResolvedValue({ data: [] });
    renderWithProviders(<CustomFieldsPanel canManage />);
    expect(await screen.findByDisplayValue('Facing')).toBeInTheDocument();
    expect(screen.getByLabelText('Field 1 type')).toBeDisabled(); // a saved field's type is fixed
    await userEvent.click(screen.getByRole('button', { name: /add field/i }));
    await userEvent.type(screen.getByLabelText('Field 2 name'), 'Family size');
    await userEvent.selectOptions(screen.getByLabelText('Field 2 type'), 'number');
    await userEvent.click(screen.getByRole('button', { name: /save fields/i }));
    await waitFor(() => expect(settingsApi.saveCustomFields).toHaveBeenCalled());
    const sent = settingsApi.saveCustomFields.mock.calls[0][0];
    expect(sent[0]).toMatchObject({ key: 'facing', type: 'select', options: ['North'], required: true });
    expect(sent[1]).toMatchObject({ label: 'Family size', type: 'number' });
    expect(sent[1].key).toBeUndefined();
  });
});

describe('files and storage', () => {
  it('shows usage, file metadata and the sensitive marker, with no download link', async () => {
    settingsApi.storageSummary.mockResolvedValue({ data: { provider: 's3', usedBytes: 2_097_152, files: 3, quotaMb: 100, maxFileMb: 5, deletedFileRetentionDays: 30 } });
    settingsApi.platformLimits.mockResolvedValue({ data: { maxFileMb: 5 } });
    settingsApi.files.mockResolvedValue({ data: [{ id: 'f1', name: 'aadhaar.pdf', kind: 'id_proof', sensitive: true, ownerType: 'customer', ownerLabel: 'Customer', ownerId: 'c1', size: 2048, mimeType: 'application/pdf', uploadedByName: 'Asha', createdAt: '2026-11-19T10:00:00.000Z', deletedAt: null }], meta });
    renderWithProviders(<FilesPanel />);
    expect(await screen.findByText('aadhaar.pdf')).toBeInTheDocument();
    expect(screen.getByText('Sensitive')).toBeInTheDocument();
    expect(screen.getByText('2.0 MB')).toBeInTheDocument();
    expect(screen.getByText(/of 100 MB/)).toBeInTheDocument();
    expect(screen.getByText(/S3-compatible bucket/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /aadhaar/i })).not.toBeInTheDocument();
  });

  const asRole = (roleKey) => {
    settingsApi.storageSummary.mockResolvedValue({ data: { provider: 'local', usedBytes: 0, files: 0, deletedFileRetentionDays: 30 } });
    settingsApi.platformLimits.mockResolvedValue({ data: { auditRetentionDays: null, maxFileMb: 5, storageQuotaMb: null, deletedFileRetentionDays: 30 } });
    settingsApi.saveLimits.mockResolvedValue({ data: {} });
    settingsApi.files.mockResolvedValue({ data: [], meta });
    renderWithProviders(<FilesPanel />, { permissions: ['settings:view', 'settings:manage'], user: { id: 'u1', name: 'Asha', roleKey } });
  };

  it('lets the Admin change a limit, sending only what changed', async () => {
    asRole('company_admin');
    const box = await screen.findByLabelText(/largest single upload/i);
    expect(screen.getByRole('button', { name: 'Save limits' })).toBeDisabled();
    await userEvent.clear(box);
    await userEvent.type(box, '10');
    await userEvent.click(screen.getByRole('button', { name: 'Save limits' }));
    await waitFor(() => expect(settingsApi.saveLimits).toHaveBeenCalled());
    expect(settingsApi.saveLimits.mock.calls[0][0]).toEqual({ maxFileMb: 10 });
  });

  it('asks before an audit period that erases old entries', async () => {
    asRole('company_admin');
    await userEvent.type(await screen.findByLabelText(/keep the audit trail/i), '120');
    await userEvent.click(screen.getByRole('button', { name: 'Save limits' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(/erased permanently/i);
    expect(settingsApi.saveLimits).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save limits' }));
    await waitFor(() => expect(settingsApi.saveLimits).toHaveBeenCalled());
    expect(settingsApi.saveLimits.mock.calls[0][0]).toEqual({ auditRetentionDays: 120 });
  });

  it('shows no limit boxes to other roles', async () => {
    asRole('sales_manager');
    expect(await screen.findByText('No files yet')).toBeInTheDocument();
    expect(screen.queryByLabelText(/largest single upload/i)).not.toBeInTheDocument();
  });
});

describe('company logo', () => {
  it('rejects a file that is not an image before sending it', async () => {
    settingsApi.logoBlob.mockResolvedValue(null);
    renderWithProviders(<CompanyLogoCard canManage />);
    await screen.findByText('No logo yet');
    const input = screen.getByLabelText('Upload company logo');
    await userEvent.upload(input, new File(['x'], 'logo.exe', { type: 'application/octet-stream' }), { applyAccept: false });
    expect(await screen.findByText(/Use a png, jpg, jpeg, webp image/i)).toBeInTheDocument();
    expect(settingsApi.uploadLogo).not.toHaveBeenCalled();
  });

  it('shows no change controls to people who cannot manage settings', async () => {
    settingsApi.logoBlob.mockResolvedValue(null);
    renderWithProviders(<CompanyLogoCard canManage={false} />);
    await screen.findByText('No logo yet');
    expect(screen.queryByLabelText('Upload company logo')).not.toBeInTheDocument();
  });
});

describe('date format', () => {
  it('writes dates in the company format', () => {
    const iso = '2026-11-05T09:07:00';
    setDateFormat('DD/MM/YYYY');
    expect(formatDate(iso)).toMatch(/^05\/11\/2026, /);
    setDateFormat('MM/DD/YYYY');
    expect(formatDate(iso)).toMatch(/^11\/05\/2026, /);
    setDateFormat('YYYY-MM-DD');
    expect(formatDate(iso)).toMatch(/^2026-11-05, /);
    setDateFormat('DD MMM YYYY');
    expect(formatDate(iso)).toMatch(/^05 Nov 2026, /);
    setDateFormat('nonsense');
    expect(formatDate(iso)).toMatch(/^05 Nov 2026, /); // an unknown value changes nothing
  });
});
