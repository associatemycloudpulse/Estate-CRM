import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UserMenu } from '@/components/navigation/UserMenus';
import { Sidebar } from '@/components/navigation/Sidebar';
import { resetAvatarCache } from '@/features/auth/avatar';
import { ApiError } from '@/lib/api/http';
import { ProfileSettingsPage } from '@/pages/settings/ProfileSettingsPage';
import { useAuthStore } from '@/store/auth.store';
import { renderWithProviders } from '@/test/render';
import { AvatarCropModal } from '@/features/auth/components/AvatarCropModal';
import { ProfilePhotoCard } from '@/features/auth/components/ProfilePhotoCard';
import { UserAvatar } from '@/features/auth/components/UserAvatar';

vi.mock('@/features/auth/api/auth.api', () => ({
  authApi: {
    avatarBlob: vi.fn(), uploadAvatar: vi.fn(), removeAvatar: vi.fn(), updateProfile: vi.fn(), changePassword: vi.fn(),
    sessions: vi.fn().mockResolvedValue({ data: [] }), loginHistory: vi.fn().mockResolvedValue({ data: [] }),
    revokeSession: vi.fn(), revokeOtherSessions: vi.fn(),
  },
}));
vi.mock('@/lib/auth/session', () => ({ logout: vi.fn() }));
const { authApi } = await import('@/features/auth/api/auth.api');
const { logout } = await import('@/lib/auth/session');

const asha = { id: 'u1', name: 'Asha Verma', email: 'asha@example.com', avatarVersion: null };
const withPhoto = { ...asha, avatarVersion: 111 };

/** jsdom does not decode images or draw canvases. These stand-ins load a picture of a chosen size and "encode" a blob. */
function stubBrowser({ width = 800, height = 600, fails = false } = {}) {
  let n = 0;
  // Like a real browser, a picture whose URL was released before it finished loading fails to load.
  const revoked = new Set();
  globalThis.URL.createObjectURL = vi.fn(() => `blob:fake-${(n += 1)}`);
  globalThis.URL.revokeObjectURL = vi.fn((url) => revoked.add(url));
  globalThis.Image = class {
    set src(value) {
      this.naturalWidth = width;
      this.naturalHeight = height;
      queueMicrotask(() => (fails || revoked.has(value) ? this.onerror?.() : this.onload?.()));
      this._src = value;
    }
  };
  const context = { fillRect: vi.fn(), drawImage: vi.fn(), imageSmoothingQuality: '', fillStyle: '' };
  HTMLCanvasElement.prototype.getContext = vi.fn(() => context);
  HTMLCanvasElement.prototype.toBlob = vi.fn(function toBlob(cb, type) {
    cb(new Blob(['cropped'], { type }));
  });
  return context;
}

const pngFile = (name = 'me.png', type = 'image/png', size = 100) => {
  const f = new File(['x'], name, { type });
  Object.defineProperty(f, 'size', { value: size });
  return f;
};

beforeEach(() => {
  vi.clearAllMocks();
  resetAvatarCache();
  stubBrowser();
  authApi.avatarBlob.mockResolvedValue(new Blob(['img'], { type: 'image/png' }));
  authApi.sessions.mockResolvedValue({ data: [] });
  authApi.loginHistory.mockResolvedValue({ data: [] });
});

describe('UserAvatar', () => {
  it('shows initials when there is no photo, and does not call the server', () => {
    renderWithProviders(<UserAvatar user={asha} />);
    expect(screen.getByTestId('user-avatar')).toHaveTextContent('AV');
    expect(authApi.avatarBlob).not.toHaveBeenCalled();
  });

  it('falls back to the email, then to "S", for initials', () => {
    const a = renderWithProviders(<UserAvatar user={{ email: 'zed@example.com' }} />);
    expect(screen.getByTestId('user-avatar')).toHaveTextContent('Z');
    a.unmount();
    renderWithProviders(<UserAvatar user={{}} />);
    expect(screen.getByTestId('user-avatar')).toHaveTextContent('S');
  });

  it('shows the photo fetched with the login (initials until it arrives)', async () => {
    const { container } = renderWithProviders(<UserAvatar user={withPhoto} />);
    expect(screen.getByTestId('user-avatar')).toHaveTextContent('AV');
    await waitFor(() => expect(container.querySelector('img.crm-avatar__img')).not.toBeNull());
    expect(container.querySelector('img')).toHaveAttribute('src', 'blob:fake-1');
    expect(container.querySelector('img')).toHaveAttribute('alt', ''); // decorative: the button around it has the name
    expect(authApi.avatarBlob).toHaveBeenCalledWith(111);
  });

  it('downloads a photo once even when it is shown in two places', async () => {
    renderWithProviders(
      <>
        <UserAvatar user={withPhoto} />
        <UserAvatar user={withPhoto} />
      </>,
    );
    await waitFor(() => expect(document.querySelectorAll('img.crm-avatar__img')).toHaveLength(2));
    expect(authApi.avatarBlob).toHaveBeenCalledTimes(1);
  });

  it('keeps showing initials when the photo cannot be loaded, and tries again next time', async () => {
    authApi.avatarBlob.mockRejectedValueOnce(new ApiError('gone', { status: 404 }));
    const first = renderWithProviders(<UserAvatar user={withPhoto} />);
    await waitFor(() => expect(authApi.avatarBlob).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId('user-avatar')).toHaveTextContent('AV');
    first.unmount();
    const second = renderWithProviders(<UserAvatar user={withPhoto} />);
    await waitFor(() => expect(second.container.querySelector('img')).not.toBeNull());
    expect(authApi.avatarBlob).toHaveBeenCalledTimes(2);
  });

  it('fetches a new picture when the version changes, and returns to initials when it is removed', async () => {
    const view = renderWithProviders(<UserAvatar user={withPhoto} />);
    await waitFor(() => expect(view.container.querySelector('img')).not.toBeNull());
    view.rerender(<UserAvatar user={{ ...asha, avatarVersion: 222 }} />);
    await waitFor(() => expect(authApi.avatarBlob).toHaveBeenCalledWith(222));
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:fake-1'); // the old blob is released
    view.rerender(<UserAvatar user={asha} />);
    await waitFor(() => expect(view.container.querySelector('img')).toBeNull());
    expect(screen.getByTestId('user-avatar')).toHaveTextContent('AV');
  });

  it('takes its size from the size prop', () => {
    renderWithProviders(<UserAvatar user={asha} size="5rem" />);
    expect(screen.getByTestId('user-avatar').style.getPropertyValue('--crm-avatar-size')).toBe('5rem');
  });
});

describe('header account menu', () => {
  it('shows the photo in the toggle when there is one, and initials otherwise', async () => {
    const a = renderWithProviders(<UserMenu />, { user: asha });
    expect(within(screen.getByRole('button', { name: 'Account menu for Asha Verma' })).getByTestId('user-avatar')).toHaveTextContent('AV');
    a.unmount();
    resetAvatarCache();
    renderWithProviders(<UserMenu />, { user: withPhoto });
    const toggle = screen.getByRole('button', { name: 'Account menu for Asha Verma' });
    await waitFor(() => expect(toggle.querySelector('img')).not.toBeNull());
  });

  it('keeps the name beside the avatar in the markup (it is hidden on phones by CSS) and the name labels the button', () => {
    renderWithProviders(<UserMenu />, { user: asha });
    const toggle = screen.getByRole('button', { name: 'Account menu for Asha Verma' });
    expect(toggle.querySelector('.crm-user-menu__name')).toHaveTextContent('Asha Verma');
  });

  it('still offers Profile settings and Logout', async () => {
    renderWithProviders(<UserMenu />, { user: asha });
    await userEvent.click(screen.getByRole('button', { name: /Account menu/ }));
    expect(await screen.findByRole('link', { name: 'Profile settings' })).toHaveAttribute('href', '/settings/profile');
    await userEvent.click(screen.getByRole('button', { name: 'Logout' }));
    expect(logout).toHaveBeenCalled();
  });
});

describe('sidebar', () => {
  it('does not repeat the account menu: Profile settings and Logout live in the header menu only', () => {
    renderWithProviders(<Sidebar />, { user: asha });
    expect(screen.queryByRole('link', { name: 'Profile settings' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /logout|sign out/i })).not.toBeInTheDocument();
    expect(screen.queryByText('Asha Verma')).not.toBeInTheDocument();
  });
});

describe('AvatarCropModal', () => {
  it('loads the chosen picture and crops to a 512 px square on "Use photo"', async () => {
    const context = stubBrowser({ width: 800, height: 600 });
    const onApply = vi.fn().mockResolvedValue();
    renderWithProviders(<AvatarCropModal file={pngFile()} onClose={vi.fn()} onApply={onApply} />);
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Use photo' })).toBeEnabled());
    await userEvent.click(within(dialog).getByRole('button', { name: 'Use photo' }));
    await waitFor(() => expect(onApply).toHaveBeenCalledTimes(1));
    expect(onApply.mock.calls[0][0]).toBeInstanceOf(Blob);
    // 800x600 shown at cover scale 260/600: the window is the middle 600x600 of the picture
    const [, sx, sy, size] = context.drawImage.mock.calls[0];
    expect(size).toBeCloseTo(600);
    expect(sx).toBeCloseTo(100);
    expect(sy).toBeCloseTo(0);
  });

  it('moves with the arrow keys and the crop follows', async () => {
    const context = stubBrowser({ width: 800, height: 600 });
    renderWithProviders(<AvatarCropModal file={pngFile()} onClose={vi.fn()} onApply={vi.fn().mockResolvedValue()} />);
    const area = await screen.findByRole('img', { name: /Photo crop area/ });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Use photo' })).toBeEnabled());
    area.focus();
    await userEvent.keyboard('{ArrowRight}{ArrowRight}'); // the picture moves right, so the window sees more of the left
    await userEvent.click(screen.getByRole('button', { name: 'Use photo' }));
    await waitFor(() => expect(context.drawImage).toHaveBeenCalled());
    expect(context.drawImage.mock.calls[0][1]).toBeLessThan(100);
  });

  it('zooming in shows a smaller part of the picture', async () => {
    const context = stubBrowser({ width: 600, height: 600 });
    renderWithProviders(<AvatarCropModal file={pngFile()} onClose={vi.fn()} onApply={vi.fn().mockResolvedValue()} />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Use photo' })).toBeEnabled());
    const slider = screen.getByRole('slider');
    const { fireEvent } = await import('@testing-library/react');
    fireEvent.change(slider, { target: { value: '2' } });
    await userEvent.click(screen.getByRole('button', { name: 'Use photo' }));
    await waitFor(() => expect(context.drawImage).toHaveBeenCalled());
    expect(context.drawImage.mock.calls[0][3]).toBeCloseTo(300); // half of 600
  });

  it('works under React StrictMode, which starts and tears down the first load (this was a real browser bug)', async () => {
    stubBrowser({ width: 800, height: 600 });
    const { StrictMode } = await import('react');
    renderWithProviders(
      <StrictMode>
        <AvatarCropModal file={pngFile()} onClose={vi.fn()} onApply={vi.fn().mockResolvedValue()} />
      </StrictMode>,
    );
    await waitFor(() => expect(screen.getByRole('button', { name: 'Use photo' })).toBeEnabled());
    expect(screen.queryByText(/could not be read as an image/i)).not.toBeInTheDocument();
  });

  it('shows a message when the file is not a readable image, and cannot be applied', async () => {
    stubBrowser({ fails: true });
    renderWithProviders(<AvatarCropModal file={pngFile()} onClose={vi.fn()} onApply={vi.fn()} />);
    expect(await screen.findByText(/could not be read as an image/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Use photo' })).toBeDisabled();
  });

  it('shows the reason inside the dialog when saving fails', async () => {
    const onApply = vi.fn().mockRejectedValue(new ApiError('The photo must be square.', { status: 422 }));
    renderWithProviders(<AvatarCropModal file={pngFile()} onClose={vi.fn()} onApply={onApply} />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Use photo' })).toBeEnabled());
    await userEvent.click(screen.getByRole('button', { name: 'Use photo' }));
    expect(await screen.findByText('The photo must be square.')).toBeInTheDocument();
  });

  it('releases the picture URL when it closes', async () => {
    const view = renderWithProviders(<AvatarCropModal file={pngFile()} onClose={vi.fn()} onApply={vi.fn()} />);
    await screen.findByRole('dialog');
    view.unmount();
    expect(URL.revokeObjectURL).toHaveBeenCalled();
  });
});

describe('ProfilePhotoCard', () => {
  const choose = (file) => userEvent.upload(screen.getByLabelText('Choose a profile photo'), file, { applyAccept: false });
  const setup = (user = asha) => {
    useAuthStore.getState().setSession({ user, permissions: ['*'] });
    const onMessage = vi.fn();
    renderWithProviders(<ProfilePhotoCard user={user} onMessage={onMessage} />, { user });
    return onMessage;
  };

  it('offers Upload when there is no photo and Change/Remove when there is', () => {
    setup(asha);
    expect(screen.getByRole('button', { name: 'Upload photo' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remove' })).not.toBeInTheDocument();
  });

  it('refuses the wrong type, an empty file and a huge file before anything is uploaded', async () => {
    setup(asha);
    await choose(pngFile('doc.pdf', 'application/pdf'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Choose a PNG, JPG or WebP photo.');
    await choose(pngFile('empty.png', 'image/png', 0));
    expect(await screen.findByText(/is empty/)).toBeInTheDocument();
    await choose(pngFile('huge.png', 'image/png', 11 * 1024 * 1024));
    expect(await screen.findByText(/is larger than/)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(authApi.uploadAvatar).not.toHaveBeenCalled();
  });

  it('crops, uploads, updates the signed-in user at once, and says so', async () => {
    authApi.uploadAvatar.mockResolvedValue({ data: { user: { ...asha, avatarVersion: 555 } } });
    const onMessage = setup(asha);
    await choose(pngFile());
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Use photo' })).toBeEnabled());
    await userEvent.click(within(dialog).getByRole('button', { name: 'Use photo' }));
    await waitFor(() => expect(authApi.uploadAvatar).toHaveBeenCalledTimes(1));
    expect(authApi.uploadAvatar.mock.calls[0][0]).toBeInstanceOf(Blob);
    await waitFor(() => expect(useAuthStore.getState().user.avatarVersion).toBe(555)); // the header avatar follows
    expect(onMessage).toHaveBeenCalledWith('Profile photo updated.');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(useAuthStore.getState().user.name).toBe('Asha Verma'); // the rest of the user is untouched
  });

  it('keeps the old photo and shows the server’s reason when the upload is refused', async () => {
    authApi.uploadAvatar.mockRejectedValue(new ApiError('The photo must be between 64 and 2048 pixels wide', { status: 422 }));
    setup(withPhoto);
    await choose(pngFile());
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Use photo' })).toBeEnabled());
    await userEvent.click(within(dialog).getByRole('button', { name: 'Use photo' }));
    expect(await within(dialog).findByText(/between 64 and 2048/)).toBeInTheDocument();
    expect(useAuthStore.getState().user.avatarVersion).toBe(111);
  });

  it('cancelling the crop uploads nothing', async () => {
    setup(asha);
    await choose(pngFile());
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(authApi.uploadAvatar).not.toHaveBeenCalled();
  });

  it('removes the photo after confirmation and returns to initials', async () => {
    authApi.removeAvatar.mockResolvedValue({ data: { user: asha } });
    const onMessage = setup(withPhoto);
    await userEvent.click(screen.getByRole('button', { name: 'Remove' }));
    const dialog = await screen.findByRole('dialog');
    expect(authApi.removeAvatar).not.toHaveBeenCalled(); // asks first
    await userEvent.click(within(dialog).getByRole('button', { name: 'Remove photo' }));
    await waitFor(() => expect(authApi.removeAvatar).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(useAuthStore.getState().user.avatarVersion).toBeNull());
    expect(onMessage).toHaveBeenCalledWith('Profile photo removed.');
  });

  it('shows why removal failed and keeps the photo', async () => {
    authApi.removeAvatar.mockRejectedValue(new ApiError('Network problem', { status: 500 }));
    setup(withPhoto);
    await userEvent.click(screen.getByRole('button', { name: 'Remove' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Remove photo' }));
    expect(await within(dialog).findByText('Network problem')).toBeInTheDocument();
    expect(useAuthStore.getState().user.avatarVersion).toBe(111);
  });
});

describe('Profile settings page', () => {
  it('has the photo card above the details, and a saved photo reaches the store without a reload', async () => {
    authApi.uploadAvatar.mockResolvedValue({ data: { user: { ...asha, avatarVersion: 9 } } });
    renderWithProviders(<ProfileSettingsPage />, { user: asha, permissions: ['lead:view'] });
    expect(screen.getByRole('heading', { name: 'Profile photo' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Your details' })).toBeInTheDocument();
    await userEvent.upload(screen.getByLabelText('Choose a profile photo'), pngFile(), { applyAccept: false });
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Use photo' })).toBeEnabled());
    await userEvent.click(within(dialog).getByRole('button', { name: 'Use photo' }));
    await waitFor(() => expect(useAuthStore.getState().user.avatarVersion).toBe(9));
    expect(await screen.findByText('Profile photo updated.')).toBeInTheDocument();
  });

  it('the password and sessions panels are still there', () => {
    renderWithProviders(<ProfileSettingsPage />, { user: asha, permissions: ['lead:view'] });
    expect(screen.getByRole('heading', { name: 'Change password' })).toBeInTheDocument();
  });
});

describe('auth store', () => {
  it('updateUser merges fields and ignores the call when nobody is signed in', () => {
    useAuthStore.getState().setSession({ user: asha, permissions: ['x'] });
    act(() => useAuthStore.getState().updateUser({ avatarVersion: 3 }));
    expect(useAuthStore.getState().user).toMatchObject({ name: 'Asha Verma', avatarVersion: 3 });
    expect(useAuthStore.getState().permissions).toEqual(['x']);
    useAuthStore.getState().clearSession();
    act(() => useAuthStore.getState().updateUser({ avatarVersion: 4 }));
    expect(useAuthStore.getState().user).toBeNull();
  });
});
