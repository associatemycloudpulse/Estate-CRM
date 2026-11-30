import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LeadImportPage } from '@/pages/leads/LeadImportPage';
import { LeadListPage } from '@/pages/leads/LeadListPage';
import { ApiError } from '@/lib/api/http';
import { lead, lookups, meta } from '@/test/fixtures';
import { renderWithProviders } from '@/test/render';
import { AttachmentsPanel } from '@/features/leads/components/AttachmentsPanel';

vi.mock('@/features/leads/api/leads.api', () => ({
  leadsApi: {
    attachments: vi.fn(),
    uploadAttachment: vi.fn(),
    deleteAttachment: vi.fn(),
    importLeads: vi.fn(),
    list: vi.fn(),
    userOptions: vi.fn(),
  },
}));
vi.mock('@/features/settings/api/settings.api', () => ({ settingsApi: { lookups: vi.fn() } }));
vi.mock('@/lib/api/download', () => ({ downloadFile: vi.fn() }));
const { leadsApi } = await import('@/features/leads/api/leads.api');
const { settingsApi } = await import('@/features/settings/api/settings.api');
const { downloadFile } = await import('@/lib/api/download');

const file = (name, size, type = 'application/pdf') => {
  const f = new File(['x'], name, { type });
  Object.defineProperty(f, 'size', { value: size });
  return f;
};
const picker = () => screen.getByLabelText('Choose a file to upload');

const doc = (over = {}) => ({
  id: 'd1',
  name: 'agreement.pdf',
  mimeType: 'application/pdf',
  size: 2048,
  uploadedByName: 'Meera',
  uploadedById: 'u1',
  isMine: true,
  createdAt: '2026-11-17T06:00:00.000Z',
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  settingsApi.lookups.mockResolvedValue({ data: lookups });
  leadsApi.userOptions.mockResolvedValue({ data: [] });
  leadsApi.attachments.mockResolvedValue({ data: [doc(), doc({ id: 'd2', name: 'brochure.png', isMine: false, uploadedByName: 'Rohan' })] });
});

describe('AttachmentsPanel (Part 9)', () => {
  it('lists files with size, uploader and date', async () => {
    renderWithProviders(<AttachmentsPanel leadId="l1" canUpload canDelete canAssign={false} />);
    expect(await screen.findByText('agreement.pdf')).toBeInTheDocument();
    expect(screen.getByText(/2\.0 KB · Meera/)).toBeInTheDocument();
    expect(screen.getByText('brochure.png')).toBeInTheDocument();
  });

  it('shows an empty state and an error state', async () => {
    leadsApi.attachments.mockResolvedValueOnce({ data: [] });
    const a = renderWithProviders(<AttachmentsPanel leadId="l1" canUpload canDelete canAssign={false} />);
    expect(await screen.findByText('No files yet')).toBeInTheDocument();
    a.unmount();
    leadsApi.attachments.mockRejectedValueOnce(new ApiError('boom', { status: 500 }));
    renderWithProviders(<AttachmentsPanel leadId="l1" canUpload canDelete canAssign={false} />);
    expect(await screen.findByText(/something went wrong/i)).toBeInTheDocument();
  });

  it('downloads through the authenticated helper using the stored file name', async () => {
    downloadFile.mockResolvedValue('agreement.pdf');
    renderWithProviders(<AttachmentsPanel leadId="l1" canUpload canDelete canAssign={false} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Download agreement.pdf' }));
    await waitFor(() => expect(downloadFile).toHaveBeenCalledWith('/leads/l1/attachments/d1/download', 'agreement.pdf'));
  });

  it('shows a download failure', async () => {
    downloadFile.mockRejectedValue(new ApiError('File not found', { status: 404 }));
    renderWithProviders(<AttachmentsPanel leadId="l1" canUpload canDelete canAssign={false} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Download agreement.pdf' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('File not found');
  });

  it('uploads a chosen file', async () => {
    leadsApi.uploadAttachment.mockResolvedValue({ data: doc() });
    renderWithProviders(<AttachmentsPanel leadId="l1" canUpload canDelete canAssign={false} />);
    await screen.findByText('agreement.pdf');
    const f = file('id-proof.pdf', 5000);
    await userEvent.upload(picker(), f);
    await waitFor(() => expect(leadsApi.uploadAttachment).toHaveBeenCalledTimes(1));
    expect(leadsApi.uploadAttachment.mock.calls[0][0]).toBe('l1');
    expect(leadsApi.uploadAttachment.mock.calls[0][1].name).toBe('id-proof.pdf');
  });

  it('uploads every allowed file dropped on the panel and says why another was refused', async () => {
    leadsApi.uploadAttachment.mockResolvedValue({ data: doc() });
    renderWithProviders(<AttachmentsPanel leadId="l1" canUpload canDelete canAssign={false} />);
    const area = await screen.findByText('agreement.pdf');
    fireEvent.drop(area, { dataTransfer: { types: ['Files'], files: [file('one.pdf', 100), file('run.exe', 100), file('two.csv', 100)] } });
    await waitFor(() => expect(leadsApi.uploadAttachment).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole('alert')).toHaveTextContent('"run.exe" is not an allowed file type');
  });

  it('takes no dropped files on an archived lead', async () => {
    renderWithProviders(<AttachmentsPanel leadId="l1" canUpload canDelete canAssign readOnly />);
    fireEvent.drop(await screen.findByText('agreement.pdf'), { dataTransfer: { types: ['Files'], files: [file('one.pdf', 100)] } });
    expect(leadsApi.uploadAttachment).not.toHaveBeenCalled();
  });

  it('rejects oversize and empty files before calling the API, and reports server rejections', async () => {
    renderWithProviders(<AttachmentsPanel leadId="l1" canUpload canDelete canAssign={false} />);
    await screen.findByText('agreement.pdf');
    fireEvent.change(picker(), { target: { files: [file('huge.pdf', 11 * 1024 * 1024)] } });
    expect(await screen.findByRole('alert')).toHaveTextContent(/larger than 10\.0 MB/);
    fireEvent.change(picker(), { target: { files: [file('empty.pdf', 0)] } });
    expect(await screen.findByRole('alert')).toHaveTextContent(/is empty/);
    expect(leadsApi.uploadAttachment).not.toHaveBeenCalled();

    leadsApi.uploadAttachment.mockRejectedValue(new ApiError('The file content does not match its extension', { status: 422 }));
    fireEvent.change(picker(), { target: { files: [file('fake.pdf', 100)] } });
    expect(await screen.findByText('The file content does not match its extension')).toBeInTheDocument();
  });

  it('lets people remove their own files, and assigners remove anyone’s', async () => {
    leadsApi.deleteAttachment.mockResolvedValue({ data: { ok: true } });
    const a = renderWithProviders(<AttachmentsPanel leadId="l1" canUpload canDelete canAssign={false} />);
    await screen.findByText('agreement.pdf');
    expect(screen.getByRole('button', { name: 'Remove agreement.pdf' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remove brochure.png' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Remove agreement.pdf' }));
    await waitFor(() => expect(leadsApi.deleteAttachment).toHaveBeenCalledTimes(1));
    expect(leadsApi.deleteAttachment.mock.calls[0].slice(0, 2)).toEqual(['l1', 'd1']);
    a.unmount();

    renderWithProviders(<AttachmentsPanel leadId="l1" canUpload canDelete canAssign />);
    expect(await screen.findByRole('button', { name: 'Remove brochure.png' })).toBeInTheDocument();
  });

  it('hides upload and remove for read-only users and archived leads', async () => {
    const a = renderWithProviders(<AttachmentsPanel leadId="l1" canUpload={false} canAssign={false} />);
    await screen.findByText('agreement.pdf');
    expect(screen.queryByRole('button', { name: 'Upload file' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Remove/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download agreement.pdf' })).toBeInTheDocument();
    a.unmount();
    renderWithProviders(<AttachmentsPanel leadId="l1" canUpload canDelete canAssign readOnly />);
    await screen.findByText('agreement.pdf');
    expect(screen.queryByRole('button', { name: 'Upload file' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Remove/ })).not.toBeInTheDocument();
  });
});

describe('LeadImportPage (Part 9)', () => {
  const report = (over = {}) => ({
    dryRun: true, total: 5, valid: 3, duplicates: 1, invalid: 1, created: 0,
    errors: [{ row: 3, field: 'phone', message: 'Enter a valid phone number' }],
    duplicateRows: [{ row: 4, name: 'Dup', phone: '+919811100001', where: 'existing lead' }],
    rows: [
      { row: 3, name: 'Bad', phone: '123', email: '', status: 'invalid', reason: 'phone: Enter a valid phone number' },
      { row: 4, name: 'Dup', phone: '+919811100001', email: '', status: 'duplicate', reason: 'Duplicate phone +919811100001: same as a lead that already exists. Row skipped.' },
    ],
    sample: [], ...over,
  });
  const csv = (name = 'leads.csv', size = 100) => file(name, size, 'text/csv');
  const chooser = () => document.querySelector('input[type="file"]');

  it('needs a file before anything can be checked or imported', () => {
    renderWithProviders(<LeadImportPage />);
    expect(screen.getByRole('button', { name: 'Check file' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Import' })).toBeDisabled();
  });

  it('downloads the template and surfaces a failure', async () => {
    downloadFile.mockResolvedValueOnce('lead-import-template.csv');
    renderWithProviders(<LeadImportPage />);
    await userEvent.click(screen.getByRole('button', { name: 'Download template' }));
    expect(downloadFile).toHaveBeenCalledWith('/leads/import/template', 'lead-import-template.csv');
    downloadFile.mockRejectedValueOnce(new ApiError('Forbidden', { status: 403 }));
    await userEvent.click(screen.getByRole('button', { name: 'Download template' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Forbidden');
  });

  it('rejects non-CSV files client-side but accepts large files (no size limit)', async () => {
    renderWithProviders(<LeadImportPage />);
    fireEvent.change(chooser(), { target: { files: [file('leads.xlsx', 100)] } });
    expect(await screen.findByRole('alert')).toHaveTextContent('Please choose a .csv file.');
    fireEvent.change(chooser(), { target: { files: [csv('big.csv', 5 * 1024 * 1024)] } });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Check file' })).toBeEnabled();
  });

  it('checks the file first (dryRun), shows problems and duplicates, then imports only after confirmation', async () => {
    leadsApi.importLeads.mockResolvedValueOnce({ data: report() });
    renderWithProviders(<LeadImportPage />);
    await userEvent.upload(chooser(), csv());
    await userEvent.click(screen.getByRole('button', { name: 'Check file' }));

    expect(await screen.findByText('Check results')).toBeInTheDocument();
    expect(leadsApi.importLeads).toHaveBeenCalledWith(expect.any(File), { dryRun: true, duplicates: 'skip' });
    expect(screen.getByText('phone: Enter a valid phone number')).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Status' })).toBeInTheDocument();
    expect(screen.getByText('Duplicate')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Download rows with problems/ })).toBeInTheDocument();
    expect(screen.getByText(/same as a lead that already exists/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Import 3 leads' })).toBeEnabled();
    expect(leadsApi.importLeads).toHaveBeenCalledTimes(1); // nothing saved yet

    leadsApi.importLeads.mockResolvedValueOnce({ data: report({ dryRun: false, created: 3, valid: 3 }) });
    await userEvent.click(screen.getByRole('button', { name: 'Import 3 leads' }));
    expect(await screen.findByText('Import finished')).toBeInTheDocument();
    expect(leadsApi.importLeads).toHaveBeenLastCalledWith(expect.any(File), { dryRun: false, duplicates: 'skip' });
    expect(screen.getByText(/3 leads added/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View leads' })).toBeInTheDocument();
  });

  it('blocks importing when nothing is valid, and changing the duplicate option clears the check', async () => {
    leadsApi.importLeads.mockResolvedValue({ data: report({ valid: 0, duplicates: 0 }) });
    renderWithProviders(<LeadImportPage />);
    await userEvent.upload(chooser(), csv());
    await userEvent.click(screen.getByRole('button', { name: 'Check file' }));
    expect(await screen.findByText(/Nothing can be imported yet/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Import 0 leads' })).toBeDisabled();

    await userEvent.selectOptions(screen.getByLabelText(/phone number already exists/i), 'create');
    expect(screen.queryByText('Check results')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Check file' }));
    await waitFor(() => expect(leadsApi.importLeads).toHaveBeenLastCalledWith(expect.any(File), { dryRun: true, duplicates: 'create' }));
  });

  it('shows a server error such as missing columns', async () => {
    leadsApi.importLeads.mockRejectedValue(new ApiError('The header row must include "name" and "phone" columns', { status: 422 }));
    renderWithProviders(<LeadImportPage />);
    await userEvent.upload(chooser(), csv());
    await userEvent.click(screen.getByRole('button', { name: 'Check file' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('header row must include');
  });
});

describe('Lead export (Part 9)', () => {
  beforeEach(() => {
    leadsApi.list.mockResolvedValue({ data: [lead()], meta: meta(1) });
  });

  it('exports with the current filters but without paging', async () => {
    downloadFile.mockResolvedValue('leads.csv');
    renderWithProviders(<LeadListPage />);
    await screen.findByText('Anita Rao');
    await userEvent.selectOptions(screen.getByLabelText('Filter by lead temperature'), 'hot');
    await screen.findByText('Anita Rao');
    await userEvent.click(screen.getByRole('button', { name: 'Export CSV' }));
    await waitFor(() => expect(downloadFile).toHaveBeenCalledTimes(1));
    const url = downloadFile.mock.calls[0][0];
    expect(url).toMatch(/^\/leads\/export\?/);
    expect(url).toContain('priority=hot');
    expect(url).toContain('archived=exclude');
    expect(url).not.toContain('page=');
    expect(url).not.toContain('limit=');
  });

  it('shows an export error and hides Export/Import without the permissions', async () => {
    downloadFile.mockRejectedValue(new ApiError('Too many leads to export at once (12000)', { status: 422 }));
    const a = renderWithProviders(<LeadListPage />);
    await screen.findByText('Anita Rao');
    await userEvent.click(screen.getByRole('button', { name: 'Export CSV' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Too many leads');
    a.unmount();

    renderWithProviders(<LeadListPage />, { permissions: ['lead:view'] });
    await screen.findByText('Anita Rao');
    expect(screen.queryByRole('button', { name: 'Export CSV' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Import' })).not.toBeInTheDocument();
  });
});
