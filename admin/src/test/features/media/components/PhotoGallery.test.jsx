import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api/http';
import { renderWithProviders } from '@/test/render';
import { PhotoGallery } from '@/features/media/components/PhotoGallery';

vi.mock('@/features/media/api/media.api', () => ({
  mediaApi: { list: vi.fn(), upload: vi.fn(), setCover: vi.fn(), remove: vi.fn(), fileBlob: vi.fn() },
}));
const { mediaApi } = await import('@/features/media/api/media.api');

const photo = (over = {}) => ({ id: 'm1', name: 'front.png', caption: null, mimeType: 'image/png', size: 2048, isCover: true, createdAt: '2026-11-17T06:00:00.000Z', ...over });
const file = (name, size = 100, type = 'image/png') => {
  const f = new File(['x'], name, { type });
  Object.defineProperty(f, 'size', { value: size });
  return f;
};

beforeEach(() => {
  vi.clearAllMocks();
  mediaApi.fileBlob.mockResolvedValue(new Blob(['x'], { type: 'image/png' }));
  globalThis.URL.createObjectURL = vi.fn(() => 'blob:photo');
  globalThis.URL.revokeObjectURL = vi.fn();
});

describe('PhotoGallery', () => {
  it('shows photos with the cover marked, fetching each image through the API', async () => {
    mediaApi.list.mockResolvedValue({ data: [photo(), photo({ id: 'm2', name: 'side.jpg', isCover: false })] });
    renderWithProviders(<PhotoGallery kind="projects" ownerId="p1" canManage />);
    const images = await screen.findAllByRole('img');
    expect(images).toHaveLength(2);
    expect(images[0]).toHaveAttribute('src', 'blob:photo');
    expect(screen.getByText('Cover')).toBeInTheDocument();
    expect(mediaApi.list).toHaveBeenCalledWith('projects', 'p1');
    expect(mediaApi.fileBlob).toHaveBeenCalledWith('projects', 'p1', 'm2');
    // Only the non-cover photo offers "Make cover".
    expect(screen.getAllByRole('button', { name: /make .* the cover/i })).toHaveLength(1);
  });

  it('shows empty, error and could-not-load states', async () => {
    mediaApi.list.mockResolvedValueOnce({ data: [] });
    const a = renderWithProviders(<PhotoGallery kind="properties" ownerId="u1" canManage={false} />);
    expect(await screen.findByText('No photos yet')).toBeInTheDocument();
    a.unmount();

    mediaApi.list.mockRejectedValueOnce(new ApiError('boom', { status: 500 }));
    const b = renderWithProviders(<PhotoGallery kind="properties" ownerId="u1" canManage={false} />);
    expect(await screen.findByRole('button', { name: /try again|retry/i })).toBeInTheDocument();
    b.unmount();

    mediaApi.list.mockResolvedValueOnce({ data: [photo()] });
    mediaApi.fileBlob.mockRejectedValueOnce(new Error('gone'));
    renderWithProviders(<PhotoGallery kind="properties" ownerId="u1" canManage={false} />);
    expect(await screen.findByText('Could not load')).toBeInTheDocument();
  });

  it('hides every change control without permission or when read-only', async () => {
    mediaApi.list.mockResolvedValue({ data: [photo(), photo({ id: 'm2', isCover: false })] });
    const a = renderWithProviders(<PhotoGallery kind="projects" ownerId="p1" canManage={false} />);
    await screen.findAllByRole('img');
    expect(screen.queryByRole('button', { name: /add photo|remove|make/i })).not.toBeInTheDocument();
    a.unmount();
    renderWithProviders(<PhotoGallery kind="projects" ownerId="p1" canManage readOnly />);
    await screen.findAllByRole('img');
    expect(screen.queryByRole('button', { name: /add photo|remove|make/i })).not.toBeInTheDocument();
  });

  it('uploads a valid photo and refuses oversized or empty ones before calling the API', async () => {
    mediaApi.list.mockResolvedValue({ data: [] });
    mediaApi.upload.mockResolvedValue({ data: photo() });
    renderWithProviders(<PhotoGallery kind="projects" ownerId="p1" canManage />);
    await screen.findByText('No photos yet');
    const input = screen.getByLabelText('Choose a photo to upload');

    await userEvent.upload(input, file('huge.png', 6 * 1024 * 1024), { applyAccept: false });
    expect(await screen.findByRole('alert')).toHaveTextContent(/larger than/);
    await userEvent.upload(input, file('empty.png', 0), { applyAccept: false });
    expect(await screen.findByRole('alert')).toHaveTextContent(/is empty/);
    expect(mediaApi.upload).not.toHaveBeenCalled();

    await userEvent.upload(input, file('ok.png'));
    await waitFor(() => expect(mediaApi.upload).toHaveBeenCalledTimes(1));
    expect(mediaApi.upload.mock.calls[0].slice(0, 2)).toEqual(['projects', 'p1']);
    expect(mediaApi.upload.mock.calls[0][2].name).toBe('ok.png');
  });

  it('takes photos dropped on it, several at once, and names the file it cannot take', async () => {
    mediaApi.list.mockResolvedValue({ data: [] });
    mediaApi.upload.mockResolvedValue({ data: photo() });
    renderWithProviders(<PhotoGallery kind="properties" ownerId="u1" canManage />);
    const zone = await screen.findByText('Drag and drop photos here, or');
    const dataTransfer = { types: ['Files'], files: [file('a.png'), file('notes.pdf', 100, 'application/pdf'), file('b.jpg', 100, 'image/jpeg')] };
    fireEvent.dragOver(zone, { dataTransfer });
    expect(screen.getByText('Drop the photos to add them')).toBeInTheDocument();
    fireEvent.drop(zone, { dataTransfer });
    await waitFor(() => expect(mediaApi.upload).toHaveBeenCalledTimes(2));
    expect(mediaApi.upload.mock.calls.map((call) => call[2].name)).toEqual(['a.png', 'b.jpg']);
    expect(await screen.findByRole('alert')).toHaveTextContent('"notes.pdf" is not a PNG, JPG or WebP photo.');
  });

  it('shows the server message when an upload is refused', async () => {
    mediaApi.list.mockResolvedValue({ data: [] });
    mediaApi.upload.mockRejectedValue(new ApiError('The file content does not match its extension', { status: 422 }));
    renderWithProviders(<PhotoGallery kind="projects" ownerId="p1" canManage />);
    await screen.findByText('No photos yet');
    await userEvent.upload(screen.getByLabelText('Choose a photo to upload'), file('fake.png'));
    expect(await screen.findByRole('alert')).toHaveTextContent('does not match its extension');
  });

  it('changes the cover and removes a photo', async () => {
    mediaApi.list.mockResolvedValue({ data: [photo(), photo({ id: 'm2', name: 'side.jpg', isCover: false })] });
    mediaApi.setCover.mockResolvedValue({ data: photo({ id: 'm2' }) });
    mediaApi.remove.mockResolvedValue({ data: { ok: true } });
    renderWithProviders(<PhotoGallery kind="properties" ownerId="u1" canManage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Make side.jpg the cover' }));
    await waitFor(() => expect(mediaApi.setCover).toHaveBeenCalledWith('properties', 'u1', 'm2'));
    await userEvent.click(screen.getByRole('button', { name: 'Remove front.png' }));
    await waitFor(() => expect(mediaApi.remove).toHaveBeenCalledWith('properties', 'u1', 'm1'));
  });
});
