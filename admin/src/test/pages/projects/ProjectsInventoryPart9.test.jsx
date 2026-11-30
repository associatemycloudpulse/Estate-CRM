import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ProjectDocuments } from '@/features/media/components/ProjectDocuments';
import { Route, Routes } from 'react-router-dom';
import { PropertyDetailPage } from '@/pages/properties/PropertyDetailPage';
import { PropertyInventoryPage } from '@/pages/properties/PropertyInventoryPage';
import { lookups } from '@/test/fixtures';
import { pagedMeta, project, property } from '@/test/fixtures2';
import { renderWithProviders } from '@/test/render';
import { ProjectsPage } from '@/pages/projects/ProjectsPage';

vi.mock('@/features/projects/api/projects.api', () => ({
  projectsApi: { list: vi.fn(), options: vi.fn(), get: vi.fn(), create: vi.fn(), update: vi.fn(), archive: vi.fn(), restore: vi.fn() },
}));
vi.mock('@/features/properties/api/properties.api', () => ({
  propertiesApi: { list: vi.fn(), summary: vi.fn(), available: vi.fn(), get: vi.fn(), create: vi.fn(), update: vi.fn(), changePrice: vi.fn(), setStatus: vi.fn(), statusHistory: vi.fn(), priceHistory: vi.fn(), archive: vi.fn(), restore: vi.fn() },
}));
vi.mock('@/features/settings/api/settings.api', () => ({ settingsApi: { lookups: vi.fn() } }));
vi.mock('@/features/leads/api/leads.api', () => ({ leadsApi: { userOptions: vi.fn() } }));
vi.mock('@/features/media/api/media.api', () => ({
  mediaApi: { list: vi.fn(), upload: vi.fn(), setCover: vi.fn(), remove: vi.fn(), fileBlob: vi.fn() },
  documentsApi: { list: vi.fn(), upload: vi.fn(), remove: vi.fn(), fileBlob: vi.fn() },
}));
const { projectsApi } = await import('@/features/projects/api/projects.api');
const { propertiesApi } = await import('@/features/properties/api/properties.api');
const { settingsApi } = await import('@/features/settings/api/settings.api');
const { leadsApi } = await import('@/features/leads/api/leads.api');
const { documentsApi } = await import('@/features/media/api/media.api');

const summary = { total: 0, byStatus: Object.fromEntries(['available', 'reserved', 'booked', 'sold', 'unavailable'].map((s) => [s, { count: 0, valueMinor: 0 }])) };
const doc = (over = {}) => ({ id: 'd1', name: 'brochure.pdf', kind: 'brochure', mimeType: 'application/pdf', size: 204800, createdAt: '2026-11-17T06:00:00.000Z', ...over });
const file = (name, size = 100, type = 'application/pdf') => {
  const f = new File(['x'], name, { type });
  Object.defineProperty(f, 'size', { value: size });
  return f;
};

beforeEach(() => {
  vi.clearAllMocks();
  settingsApi.lookups.mockResolvedValue({ data: lookups });
  projectsApi.options.mockResolvedValue({ data: [{ id: 'p1', name: 'Green Valley', city: 'Gurugram' }] });
  propertiesApi.summary.mockResolvedValue({ data: summary });
  leadsApi.userOptions.mockResolvedValue({ data: [{ id: 'u9', name: 'Meera Manager' }] });
  documentsApi.list.mockResolvedValue({ data: [] });
  documentsApi.fileBlob.mockResolvedValue(new Blob(['%PDF-'], { type: 'application/pdf' }));
  globalThis.URL.createObjectURL = vi.fn(() => 'blob:doc');
  globalThis.URL.revokeObjectURL = vi.fn();
});

describe('Projects list (Part 09)', () => {
  it('shows location, type, status, units, price range and manager, and filters by type and manager', async () => {
    projectsApi.list.mockResolvedValue({
      data: [
        project({
          projectType: 'commercial',
          managerName: 'Meera Manager',
          stats: { total: 3, available: 2, reserved: 1, booked: 0, sold: 0, unavailable: 0, minPriceMinor: 450_000_000, maxPriceMinor: 900_000_000 },
        }),
      ],
      meta: pagedMeta(1),
    });
    renderWithProviders(<ProjectsPage />);
    const row = (await screen.findByRole('link', { name: 'Green Valley' })).closest('tr');
    expect(within(row).getByText('Acme Builders')).toBeInTheDocument();
    expect(within(row).getByText('Gurugram')).toBeInTheDocument();
    expect(within(row).getByText('Sector 56')).toBeInTheDocument();
    expect(within(row).getByText('Commercial')).toBeInTheDocument();
    expect(within(row).getByText('Meera Manager')).toBeInTheDocument();
    expect(within(row).getByText(/₹ 45 L\s*–\s*₹ 90 L/)).toBeInTheDocument();
    for (const heading of ['Location', 'Type', 'Units', 'Price range', 'Manager']) {
      expect(screen.getByRole('columnheader', { name: heading })).toBeInTheDocument();
    }

    await userEvent.selectOptions(screen.getByLabelText('Filter by type'), 'commercial');
    await waitFor(() => expect(projectsApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ projectType: 'commercial', page: 1 })));
    await userEvent.selectOptions(await screen.findByLabelText('Filter by manager'), 'u9');
    await waitFor(() => expect(projectsApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ managerId: 'u9' })));
  });

  it('shows a dash for a project with no units yet', async () => {
    projectsApi.list.mockResolvedValue({ data: [project({ stats: { total: 0, available: 0, reserved: 0, booked: 0, sold: 0, unavailable: 0, minPriceMinor: null, maxPriceMinor: null } })], meta: pagedMeta(1) });
    renderWithProviders(<ProjectsPage />);
    const row = (await screen.findByRole('link', { name: 'Green Valley' })).closest('tr');
    expect(within(row).getAllByText('—').length).toBeGreaterThan(0);
  });
});

describe('Inventory filters (Part 09)', () => {
  it('sends configuration, facing and a price range in paise to the server', async () => {
    propertiesApi.list.mockResolvedValue({ data: [property()], meta: pagedMeta(1) });
    renderWithProviders(<PropertyInventoryPage />);
    await screen.findByText('Green Valley A-101');
    fireEvent.change(screen.getByLabelText('Filter by configuration'), { target: { value: '3 BHK' } });
    await userEvent.selectOptions(screen.getByLabelText('Filter by facing'), 'north_east');
    fireEvent.change(screen.getByLabelText('Minimum price'), { target: { value: '50,00,000' } });
    fireEvent.change(screen.getByLabelText('Maximum price'), { target: { value: '90,00,000' } });
    await waitFor(() =>
      expect(propertiesApi.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ configuration: '3 BHK', facing: 'north_east', minPrice: 500_000_000, maxPrice: 900_000_000, page: 1 }),
      ),
    );
  });

  it('refuses a backwards price range without asking the server, and Reset clears everything', async () => {
    propertiesApi.list.mockResolvedValue({ data: [property()], meta: pagedMeta(1) });
    renderWithProviders(<PropertyInventoryPage />);
    await screen.findByText('Green Valley A-101');
    fireEvent.change(screen.getByLabelText('Minimum price'), { target: { value: '90,00,000' } });
    propertiesApi.list.mockClear();
    fireEvent.change(screen.getByLabelText('Maximum price'), { target: { value: '50,00,000' } });
    expect(await screen.findByText('The minimum price cannot be above the maximum price.')).toBeInTheDocument();
    for (const [params] of propertiesApi.list.mock.calls) expect(params.minPrice <= params.maxPrice).toBe(true);

    await userEvent.click(screen.getByRole('button', { name: 'Reset filters' }));
    expect(screen.queryByText('The minimum price cannot be above the maximum price.')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Minimum price')).toHaveValue('');
  });
});

describe('ProjectDocuments (Part 09)', () => {
  const chooser = (label) => screen.getByLabelText(label);

  it('lists the files, opens one through the API and lets managers remove it after a confirmation', async () => {
    documentsApi.list.mockResolvedValue({ data: [doc()] });
    documentsApi.remove.mockResolvedValue({ data: { ok: true } });
    renderWithProviders(<ProjectDocuments projectId="p1" kind="brochure" canManage />);
    await userEvent.click(await screen.findByRole('button', { name: 'brochure.pdf' }));
    await waitFor(() => expect(documentsApi.fileBlob).toHaveBeenCalledWith('p1', 'd1'));

    await userEvent.click(screen.getByRole('button', { name: 'Remove brochure.pdf' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(documentsApi.remove).toHaveBeenCalledWith('p1', 'd1'));
  });

  it('rejects the wrong type, an empty file and a file over 10 MB before calling the API, then uploads a valid PDF', async () => {
    documentsApi.upload.mockResolvedValue({ data: doc() });
    renderWithProviders(<ProjectDocuments projectId="p1" kind="brochure" canManage />);
    await screen.findByText('No brochure yet');

    fireEvent.change(chooser('Upload brochure'), { target: { files: [file('plan.png', 100, 'image/png')] } });
    expect(await screen.findByRole('alert')).toHaveTextContent('is not allowed');
    fireEvent.change(chooser('Upload brochure'), { target: { files: [file('empty.pdf', 0)] } });
    expect(await screen.findByRole('alert')).toHaveTextContent('is empty');
    fireEvent.change(chooser('Upload brochure'), { target: { files: [file('huge.pdf', 11 * 1024 * 1024)] } });
    expect(await screen.findByRole('alert')).toHaveTextContent('is larger than');
    expect(documentsApi.upload).not.toHaveBeenCalled();

    fireEvent.change(chooser('Upload brochure'), { target: { files: [file('brochure.pdf', 2048)] } });
    await waitFor(() => expect(documentsApi.upload).toHaveBeenCalledWith('p1', 'brochure', expect.any(File)));
  });

  it('accepts images as floor plans, and shows no upload or remove controls to people who cannot manage', async () => {
    documentsApi.list.mockResolvedValue({ data: [doc({ id: 'd2', name: 'plan.png', kind: 'floor_plan', mimeType: 'image/png' })] });
    const a = renderWithProviders(<ProjectDocuments projectId="p1" kind="floor_plan" canManage />);
    await screen.findByText('plan.png');
    documentsApi.upload.mockResolvedValue({ data: doc({ id: 'd3' }) });
    fireEvent.change(chooser('Upload floor plans'), { target: { files: [file('plan-2.png', 100, 'image/png')] } });
    await waitFor(() => expect(documentsApi.upload).toHaveBeenCalledWith('p1', 'floor_plan', expect.any(File)));
    a.unmount();

    renderWithProviders(<ProjectDocuments projectId="p1" kind="floor_plan" canManage={false} />);
    await screen.findByText('plan.png');
    expect(screen.queryByLabelText('Upload floor plans')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Remove/ })).not.toBeInTheDocument();
  });
});

describe('Property detail (Part 09)', () => {
  const renderPage = (permissions) =>
    renderWithProviders(<Routes><Route path="/properties/:propertyId" element={<PropertyDetailPage />} /></Routes>, { route: '/properties/u1', permissions });
  const history = [
    { id: 'e2', kind: 'reserved', fromStatus: 'available', toStatus: 'reserved', bookingId: 'b1', bookingCode: 'BK-000007', reason: null, actorName: 'Asha', occurredAt: '2026-11-17T06:00:00.000Z' },
    { id: 'e1', kind: 'created', fromStatus: null, toStatus: 'available', bookingId: null, bookingCode: null, reason: null, actorName: 'Admin', occurredAt: '2026-11-10T06:00:00.000Z' },
  ];
  beforeEach(() => {
    propertiesApi.get.mockResolvedValue({ data: property() });
    propertiesApi.statusHistory.mockResolvedValue({ data: history });
    propertiesApi.priceHistory.mockResolvedValue({ data: [
      { id: 'h2', kind: 'change', fromPriceMinor: 750_000_000, toPriceMinor: 800_000_000, reason: 'Festive offer ended', changedByName: 'Asha', changedAt: '2026-11-15T06:00:00.000Z' },
      { id: 'h1', kind: 'initial', fromPriceMinor: null, toPriceMinor: 750_000_000, reason: 'Initial price', changedByName: 'Admin', changedAt: '2026-11-10T06:00:00.000Z' },
    ] });
  });

  it('shows who changed the availability and links each change to its booking', async () => {
    renderPage(['*']);
    const list = await screen.findByRole('table', { name: 'Availability history' });
    expect(within(list).getByText('Available → Reserved')).toBeInTheDocument();
    expect(within(list).getByRole('link', { name: 'BK-000007' })).toHaveAttribute('href', '/bookings/b1');
    expect(within(list).getByText(/Listed/)).toBeInTheDocument();
  });

  it('reads the price history from the PropertyPriceHistory endpoint and shows each change with the price it came from', async () => {
    renderPage(['*']);
    const table = (await screen.findByText('Festive offer ended')).closest('table');
    expect(propertiesApi.priceHistory).toHaveBeenCalledWith('u1');
    const changed = within(table).getByText('Festive offer ended').closest('tr');
    expect(within(changed).getByText(/^₹ 80 L$/)).toBeInTheDocument();
    expect(within(changed).getByText(/from ₹ 75 L/)).toBeInTheDocument();
    expect(within(changed).getByText('Asha')).toBeInTheDocument();
    expect(within(table).getByText('Initial price')).toBeInTheDocument();
  });

  it('shows the booking code as plain text to people who cannot open bookings', async () => {
    renderPage(['property:view']);
    const list = await screen.findByRole('table', { name: 'Availability history' });
    expect(within(list).getByText(/BK-000007/)).toBeInTheDocument();
    expect(within(list).queryByRole('link', { name: 'BK-000007' })).not.toBeInTheDocument();
  });

  it('offers Change price only to people with the price permission', async () => {
    const a = renderPage(['property:view', 'property:manage']);
    await screen.findByRole('heading', { name: 'Green Valley A-101' });
    expect(screen.getByRole('button', { name: 'Edit' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Change price' })).not.toBeInTheDocument();
    a.unmount();
    renderPage(['property:view', 'property:manage', 'property:price']);
    expect(await screen.findByRole('button', { name: 'Change price' })).toBeEnabled();
  });
});

describe('ProjectDocuments drag and drop', () => {
  const drop = (target, files) => fireEvent.drop(target, { dataTransfer: { files, types: ['Files'] } });

  it('uploads every dropped file that is allowed and says why another was refused', async () => {
    documentsApi.list.mockResolvedValue({ data: [] });
    documentsApi.upload.mockReset().mockResolvedValue({ data: {} });
    renderWithProviders(<ProjectDocuments projectId="p1" kind="floor_plan" canManage />);
    const area = await screen.findByText('No floor plans yet');
    drop(area, [new File(['a'], 'one.png', { type: 'image/png' }), new File(['b'], 'run.exe'), new File(['c'], 'two.pdf', { type: 'application/pdf' })]);
    await waitFor(() => expect(documentsApi.upload).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole('alert')).toHaveTextContent('"run.exe" is not allowed');
  });

  it('takes no files from people who cannot manage', async () => {
    documentsApi.list.mockResolvedValue({ data: [] });
    documentsApi.upload.mockReset();
    renderWithProviders(<ProjectDocuments projectId="p1" kind="floor_plan" canManage={false} />);
    drop(await screen.findByText('No floor plans yet'), [new File(['a'], 'one.png', { type: 'image/png' })]);
    expect(documentsApi.upload).not.toHaveBeenCalled();
  });
});
