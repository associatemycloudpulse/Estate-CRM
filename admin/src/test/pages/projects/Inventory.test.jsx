import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api/http';
import { PropertyDetailPage } from '@/pages/properties/PropertyDetailPage';
import { PropertyInventoryPage } from '@/pages/properties/PropertyInventoryPage';
import { lookups } from '@/test/fixtures';
import { pagedMeta, project, property } from '@/test/fixtures2';
import { renderWithProviders } from '@/test/render';
import { ProjectDetailPage } from '@/pages/projects/ProjectDetailPage';
import { ProjectsPage } from '@/pages/projects/ProjectsPage';

vi.mock('@/features/projects/api/projects.api', () => ({
  projectsApi: { list: vi.fn(), options: vi.fn(), get: vi.fn(), create: vi.fn(), update: vi.fn(), archive: vi.fn(), restore: vi.fn() },
}));
vi.mock('@/features/properties/api/properties.api', () => ({
  propertiesApi: { list: vi.fn(), summary: vi.fn(), available: vi.fn(), get: vi.fn(), create: vi.fn(), update: vi.fn(), changePrice: vi.fn(), setStatus: vi.fn(), statusHistory: vi.fn().mockResolvedValue({ data: [] }), priceHistory: vi.fn(), archive: vi.fn(), restore: vi.fn() },
}));
vi.mock('@/features/settings/api/settings.api', () => ({ settingsApi: { lookups: vi.fn() } }));
// The detail pages embed a photo gallery; these tests are about the page itself, so the gallery starts empty.
vi.mock('@/features/media/api/media.api', () => ({
  mediaApi: { list: vi.fn().mockResolvedValue({ data: [] }), upload: vi.fn(), setCover: vi.fn(), remove: vi.fn(), fileBlob: vi.fn() },
  documentsApi: { list: vi.fn().mockResolvedValue({ data: [] }), upload: vi.fn(), remove: vi.fn(), fileBlob: vi.fn() },
}));
vi.mock('@/features/bookings/api/bookings.api', () => ({ bookingsApi: { create: vi.fn() } }));
const { projectsApi } = await import('@/features/projects/api/projects.api');
const { propertiesApi } = await import('@/features/properties/api/properties.api');
const { settingsApi } = await import('@/features/settings/api/settings.api');

const byStatus = (over = {}) => ({
  total: 5,
  byStatus: {
    available: { count: 3, valueMinor: 2_000_000_000 }, reserved: { count: 1, valueMinor: 750_000_000 }, booked: { count: 1, valueMinor: 750_000_000 },
    sold: { count: 0, valueMinor: 0 }, unavailable: { count: 0, valueMinor: 0 }, ...over,
  },
});

beforeEach(() => {
  vi.clearAllMocks();
  settingsApi.lookups.mockResolvedValue({ data: lookups });
  projectsApi.options.mockResolvedValue({ data: [{ id: 'p1', name: 'Green Valley', city: 'Gurugram' }] });
  propertiesApi.summary.mockResolvedValue({ data: byStatus() });
});

describe('ProjectsPage (Part 11)', () => {
  it('lists projects with unit stats and sends filters to the server', async () => {
    projectsApi.list.mockResolvedValue({ data: [project()], meta: pagedMeta(1) });
    renderWithProviders(<ProjectsPage />);
    expect(screen.getByRole('status', { name: /loading projects/i })).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'Green Valley' })).toHaveAttribute('href', '/projects/p1');
    // The Units column is just the number of units; the status breakdown lives on the project's own page.
    expect(within(screen.getByRole('link', { name: 'Green Valley' }).closest('tr')).getByText('3')).toBeInTheDocument();
    expect(screen.queryByText('2 available')).not.toBeInTheDocument();
    expect(projectsApi.list).toHaveBeenCalledWith(expect.objectContaining({ archived: 'exclude', page: 1, limit: 10 }));
    await userEvent.selectOptions(screen.getByLabelText('Filter by status'), 'ready_to_move');
    await waitFor(() => expect(projectsApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ lifecycleStatus: 'ready_to_move', page: 1 })));
  });

  it('shows empty, forbidden and error states', async () => {
    projectsApi.list.mockResolvedValueOnce({ data: [], meta: pagedMeta(0) });
    const a = renderWithProviders(<ProjectsPage />);
    expect(await screen.findByText('No projects yet')).toBeInTheDocument();
    a.unmount();
    projectsApi.list.mockRejectedValueOnce(new ApiError('no', { status: 403 }));
    const b = renderWithProviders(<ProjectsPage />);
    expect(await screen.findByText(/do not have access/i)).toBeInTheDocument();
    b.unmount();
    projectsApi.list.mockRejectedValueOnce(new ApiError('boom', { status: 500 }));
    renderWithProviders(<ProjectsPage />);
    expect(await screen.findByText(/something went wrong/i)).toBeInTheDocument();
  });

  it('validates then creates a project, and shows a server error in the dialog', async () => {
    projectsApi.list.mockResolvedValue({ data: [project()], meta: pagedMeta(1) });
    projectsApi.create.mockRejectedValueOnce(new ApiError('Validation failed', { status: 422, details: [{ path: 'address.city', message: 'City is required by the server' }] }));
    renderWithProviders(<ProjectsPage />);
    await userEvent.click(await screen.findByRole('button', { name: /add project/i }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: /create project/i }));
    expect(await within(dialog).findByText('Enter at least 2 characters')).toBeInTheDocument();
    expect(within(dialog).getByText('Enter the city')).toBeInTheDocument();
    expect(projectsApi.create).not.toHaveBeenCalled();

    await userEvent.type(within(dialog).getByLabelText(/project name/i), 'Blue Sky');
    await userEvent.type(within(dialog).getByLabelText(/^city/i), 'Pune');
    await userEvent.type(within(dialog).getByLabelText(/^amenities/i), 'Pool, Gym');
    await userEvent.click(within(dialog).getByRole('button', { name: /create project/i }));
    expect(await within(dialog).findByText('City is required by the server')).toBeInTheDocument();

    projectsApi.create.mockResolvedValueOnce({ data: project() });
    await userEvent.click(within(dialog).getByRole('button', { name: /create project/i }));
    await waitFor(() => expect(projectsApi.create).toHaveBeenCalledTimes(2));
    expect(projectsApi.create.mock.calls[1][0]).toMatchObject({ name: 'Blue Sky', address: { city: 'Pune' }, amenities: ['Pool', 'Gym'], lifecycleStatus: 'upcoming', isPublished: false });
    expect(await screen.findByText('Project created.')).toBeInTheDocument();
  });

  it('warns about amenities typed without commas, and shows a server refusal on the field it names', async () => {
    projectsApi.list.mockResolvedValue({ data: [project()], meta: pagedMeta(1) });
    projectsApi.create.mockRejectedValueOnce(new ApiError('Validation failed', { status: 422, details: [{ path: 'amenities.0', message: 'Amenity refused' }] }));
    renderWithProviders(<ProjectsPage />);
    await userEvent.click(await screen.findByRole('button', { name: /add project/i }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/project name/i), 'Blue Sky');
    await userEvent.type(within(dialog).getByLabelText(/^city/i), 'Pune');
    const amenities = within(dialog).getByLabelText(/^amenities/i);
    await userEvent.type(amenities, 'Vertical Farming Gardens AI Based Energy Management Rainwater Harvesting');
    expect(within(dialog).getByText(/put a comma between amenities/i)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: /create project/i }));
    expect(projectsApi.create).not.toHaveBeenCalled();

    await userEvent.clear(amenities);
    await userEvent.type(amenities, 'Pool');
    expect(within(dialog).queryByText(/put a comma between amenities/i)).not.toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: /create project/i }));
    expect(await within(dialog).findByText('Amenity refused')).toBeInTheDocument();
  });

  it('hides Add project without project:manage', async () => {
    projectsApi.list.mockResolvedValue({ data: [project()], meta: pagedMeta(1) });
    renderWithProviders(<ProjectsPage />, { permissions: ['project:view'] });
    await screen.findByText('Green Valley');
    expect(screen.queryByRole('button', { name: /add project/i })).not.toBeInTheDocument();
  });
});

describe('ProjectDetailPage (Part 11)', () => {
  const renderPage = (options) =>
    renderWithProviders(<Routes><Route path="/projects/:projectId" element={<ProjectDetailPage />} /></Routes>, { route: '/projects/p1', ...options });

  beforeEach(() => {
    projectsApi.get.mockResolvedValue({ data: project() });
    propertiesApi.list.mockResolvedValue({ data: [property(), property({ id: 'u2', unitNumber: 'A-102', title: 'Green Valley A-102', status: 'reserved' })], meta: pagedMeta(2) });
  });

  it('shows details, unit stats and the units table', async () => {
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Green Valley' })).toBeInTheDocument();
    expect(screen.getByText('RERA-1')).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'Green Valley A-102' })).toBeInTheDocument();
    expect(propertiesApi.list).toHaveBeenCalledWith(expect.objectContaining({ projectId: 'p1' }));
  });

  it('adds a unit into this project, locked to it', async () => {
    propertiesApi.create.mockResolvedValue({ data: property() });
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: /add unit/i }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText(/^project/i)).toBeDisabled();
    await userEvent.type(within(dialog).getByLabelText(/^unit number/i), 'B-5');
    await userEvent.type(within(dialog).getByLabelText(/^title/i), 'Green Valley B-5');
    await userEvent.type(within(dialog).getByLabelText(/^price/i), '7500000');
    await userEvent.click(within(dialog).getByRole('button', { name: /create property/i }));
    await waitFor(() => expect(propertiesApi.create).toHaveBeenCalledTimes(1));
    expect(propertiesApi.create.mock.calls[0][0]).toMatchObject({ projectId: 'p1', unitNumber: 'B-5', priceMinor: 750_000_000 });
    expect(await screen.findByText('Unit added.')).toBeInTheDocument();
  });

  it('archives with a confirmation and shows the server refusal when units are booked', async () => {
    projectsApi.archive.mockRejectedValue(new ApiError('2 unit(s) are reserved, booked or sold. A project with live bookings cannot be archived.', { status: 409 }));
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Archive' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Archive' }));
    expect(await screen.findByText(/live bookings cannot be archived/)).toBeInTheDocument();
  });

  it('shows not-found and read-only states', async () => {
    projectsApi.get.mockRejectedValueOnce(new ApiError('nf', { status: 404 }));
    const a = renderPage();
    expect(await screen.findByText('Project not found')).toBeInTheDocument();
    a.unmount();
    renderPage({ permissions: ['project:view', 'property:view'] });
    await screen.findByRole('heading', { name: 'Green Valley' });
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /add unit/i })).not.toBeInTheDocument();
  });
});

describe('PropertyInventoryPage (Part 11)', () => {
  it('shows status cards with values, the table, and filters by clicking a card', async () => {
    propertiesApi.list.mockResolvedValue({ data: [property()], meta: pagedMeta(1) });
    renderWithProviders(<PropertyInventoryPage />);
    expect(await screen.findByRole('link', { name: 'Green Valley A-101' })).toHaveAttribute('href', '/properties/u1');
    expect(screen.getByText('Unit A-101 · 3 BHK · 1200 sq ft')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /^Available 3/ })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /^Booked/ }));
    await waitFor(() => expect(propertiesApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'booked', page: 1 })));
  });

  it('applies project, type and search filters; empty-with-filters can be cleared', async () => {
    propertiesApi.list.mockResolvedValue({ data: [property()], meta: pagedMeta(1) });
    renderWithProviders(<PropertyInventoryPage />);
    await screen.findByText('Green Valley A-101');
    await screen.findByRole('option', { name: 'Green Valley' });
    await userEvent.selectOptions(screen.getByLabelText('Filter by project'), 'p1');
    await waitFor(() => expect(propertiesApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ projectId: 'p1' })));
    propertiesApi.list.mockResolvedValue({ data: [], meta: pagedMeta(0) });
    await userEvent.selectOptions(screen.getByLabelText('Filter by type'), 'villa');
    expect(await screen.findByText('No properties match your filters')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /clear filters/i }));
    await waitFor(() => expect(propertiesApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ type: '', projectId: '' })));
  });

  it('validates the property form (price, unit number in a project) before calling the API', async () => {
    propertiesApi.list.mockResolvedValue({ data: [property()], meta: pagedMeta(1) });
    renderWithProviders(<PropertyInventoryPage />);
    await userEvent.click(await screen.findByRole('button', { name: /add property/i }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/^project/i), 'Green Valley'); // an exact name picks that project
    await userEvent.click(within(dialog).getByRole('button', { name: /create property/i }));
    expect(await within(dialog).findByText('Units inside a project need a unit number')).toBeInTheDocument();
    expect(within(dialog).getByText('Enter a price greater than zero')).toBeInTheDocument();
    expect(within(dialog).getByText('Enter at least 2 characters')).toBeInTheDocument();
    expect(propertiesApi.create).not.toHaveBeenCalled();
  });

  it('creates a new project from a typed name (asking for its city), then saves the property in it', async () => {
    propertiesApi.list.mockResolvedValue({ data: [property()], meta: pagedMeta(1) });
    projectsApi.create.mockResolvedValue({ data: { id: 'p9', name: 'Sunrise Heights' } });
    propertiesApi.create.mockResolvedValue({ data: property() });
    renderWithProviders(<PropertyInventoryPage />);
    await userEvent.click(await screen.findByRole('button', { name: /add property/i }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/^project/i), 'Sunrise Heights');
    expect(within(dialog).getByText(/will be created as a new project/i)).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText(/^unit number/i), 'A-101');
    await userEvent.type(within(dialog).getByLabelText(/^title/i), 'Sunrise A-101');
    await userEvent.type(within(dialog).getByLabelText(/price/i), '5000000');
    await userEvent.click(within(dialog).getByRole('button', { name: /create property/i }));
    expect(await within(dialog).findByText('Enter the city of the new project')).toBeInTheDocument();
    expect(projectsApi.create).not.toHaveBeenCalled();

    await userEvent.type(within(dialog).getByLabelText(/city of the new project/i), 'Pune');
    await userEvent.click(within(dialog).getByRole('button', { name: /create property/i }));
    await waitFor(() => expect(propertiesApi.create).toHaveBeenCalledTimes(1));
    expect(projectsApi.create.mock.calls[0][0]).toEqual({ name: 'Sunrise Heights', address: { city: 'Pune' } });
    expect(propertiesApi.create.mock.calls[0][0]).toMatchObject({ projectId: 'p9', unitNumber: 'A-101' });
  });

  it('shows a box to write the type in when "Other" is chosen, and sends it', async () => {
    propertiesApi.list.mockResolvedValue({ data: [property()], meta: pagedMeta(1) });
    propertiesApi.create.mockResolvedValue({ data: property() });
    renderWithProviders(<PropertyInventoryPage />);
    await userEvent.click(await screen.findByRole('button', { name: /add property/i }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByLabelText(/specify the type/i)).not.toBeInTheDocument();
    await userEvent.selectOptions(within(dialog).getByLabelText(/^type/i), 'other');
    await userEvent.type(within(dialog).getByLabelText(/specify the type/i), 'Penthouse');
    await userEvent.type(within(dialog).getByLabelText(/^title/i), 'Luxury 4BHK Duplex Penthouse');
    await userEvent.type(within(dialog).getByLabelText(/price/i), '9000000');
    await userEvent.click(within(dialog).getByRole('button', { name: /create property/i }));
    await waitFor(() => expect(propertiesApi.create).toHaveBeenCalledTimes(1));
    expect(propertiesApi.create.mock.calls[0][0]).toMatchObject({ type: 'other', typeOther: 'Penthouse' });
  });

  it('does not create a project for someone without project:manage', async () => {
    propertiesApi.list.mockResolvedValue({ data: [property()], meta: pagedMeta(1) });
    renderWithProviders(<PropertyInventoryPage />, { permissions: ['property:view', 'property:manage'] });
    await userEvent.click(await screen.findByRole('button', { name: /add property/i }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/^project/i), 'Brand New');
    await userEvent.type(within(dialog).getByLabelText(/^unit number/i), 'B-1');
    await userEvent.type(within(dialog).getByLabelText(/^title/i), 'Brand New B-1');
    await userEvent.type(within(dialog).getByLabelText(/price/i), '4000000');
    await userEvent.click(within(dialog).getByRole('button', { name: /create property/i }));
    expect(await within(dialog).findByText(/you do not have permission to create a new one/i)).toBeInTheDocument();
    expect(projectsApi.create).not.toHaveBeenCalled();
    expect(propertiesApi.create).not.toHaveBeenCalled();
  });

  it('shows error and empty states', async () => {
    propertiesApi.list.mockResolvedValueOnce({ data: [], meta: pagedMeta(0) });
    const a = renderWithProviders(<PropertyInventoryPage />);
    expect(await screen.findByText('No properties yet')).toBeInTheDocument();
    a.unmount();
    propertiesApi.list.mockRejectedValueOnce(new ApiError('boom', { status: 500 }));
    renderWithProviders(<PropertyInventoryPage />);
    expect(await screen.findByText(/something went wrong/i)).toBeInTheDocument();
  });
});

describe('PropertyDetailPage (Part 11)', () => {
  const renderPage = (options) =>
    renderWithProviders(<Routes><Route path="/properties/:propertyId" element={<PropertyDetailPage />} /></Routes>, { route: '/properties/u1', ...options });

  beforeEach(() => {
    propertiesApi.get.mockResolvedValue({ data: property() });
    propertiesApi.priceHistory.mockResolvedValue({ data: [{ id: 'h1', kind: 'initial', fromPriceMinor: null, toPriceMinor: 750_000_000, reason: 'Initial price', changedByName: 'Admin', changedAt: '2026-11-10T06:00:00.000Z' }] });
  });

  it('shows details, price history and availability', async () => {
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Green Valley A-101' })).toBeInTheDocument();
    expect(screen.getAllByText(/₹ 75 L/).length).toBeGreaterThan(0);
    expect(screen.getByText('Initial price')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /View project Green Valley/ })).toBeInTheDocument();
  });

  it('changes the price with validation and records the reason', async () => {
    propertiesApi.changePrice.mockResolvedValue({ data: property() });
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Change price' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Update price' }));
    expect(await within(dialog).findByText('This is the current price')).toBeInTheDocument();
    const price = within(dialog).getByLabelText(/new price/i);
    await userEvent.clear(price);
    await userEvent.type(price, '8000000');
    await userEvent.type(within(dialog).getByLabelText(/reason/i), 'Festive offer');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Update price' }));
    await waitFor(() => expect(propertiesApi.changePrice).toHaveBeenCalledTimes(1));
    expect(propertiesApi.changePrice.mock.calls[0]).toEqual(['u1', { priceMinor: 800_000_000, reason: 'Festive offer' }]);
    expect(await screen.findByText('Price updated.')).toBeInTheDocument();
  });

  it('toggles availability manually', async () => {
    propertiesApi.setStatus.mockResolvedValue({ data: property({ status: 'unavailable' }) });
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Mark unavailable' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Mark unavailable' }));
    await waitFor(() => expect(propertiesApi.setStatus).toHaveBeenCalledTimes(1));
    expect(propertiesApi.setStatus.mock.calls[0]).toEqual(['u1', { status: 'unavailable' }]);
  });

  it('locks price, status and archive while the unit is held by a booking, and links to it', async () => {
    propertiesApi.get.mockResolvedValue({ data: property({ status: 'reserved', activeBookingId: 'b9' }) });
    renderPage();
    await screen.findByRole('heading', { name: 'Green Valley A-101' });
    expect(screen.getByRole('button', { name: 'Change price' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: /^Mark/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Archive' })).toBeDisabled();
    expect(screen.getByRole('link', { name: 'Open the booking' })).toHaveAttribute('href', '/bookings/b9');
    expect(screen.queryByRole('button', { name: /reserve for a lead/i })).not.toBeInTheDocument();
  });

  it('offers reserving only for available units to people who can book', async () => {
    const a = renderPage({ permissions: ['property:view', 'booking:create'] });
    expect(await screen.findByRole('button', { name: /reserve for a lead/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    a.unmount();
    renderPage({ permissions: ['property:view'] });
    await screen.findByRole('heading', { name: 'Green Valley A-101' });
    expect(screen.queryByRole('button', { name: /reserve for a lead/i })).not.toBeInTheDocument();
  });

  it('shows not-found', async () => {
    propertiesApi.get.mockRejectedValueOnce(new ApiError('nf', { status: 404 }));
    renderPage();
    expect(await screen.findByText('Property not found')).toBeInTheDocument();
  });
});
