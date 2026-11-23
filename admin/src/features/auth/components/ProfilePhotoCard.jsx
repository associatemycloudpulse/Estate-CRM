import { useRef, useState } from 'react';
import { Camera, CheckLg, Image, Upload } from 'react-bootstrap-icons';
import Card from 'react-bootstrap/Card';
import Form from 'react-bootstrap/Form';
import { Button, ConfirmDialog } from '@/components/ui';
import { authApi } from '@/features/auth/api/auth.api';
import { AvatarCropModal } from '@/features/auth/components/AvatarCropModal';
import { UserAvatar } from '@/features/auth/components/UserAvatar';
import { useAuthStore } from '@/store/auth.store';
import { formatFileSize } from '@/lib/utils/format';
import './ProfilePhotoCard.css';

export const AVATAR_ACCEPT = '.png,.jpg,.jpeg,.webp';
const ALLOWED_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
/** The chosen file may be a big camera photo; only its 512 px crop is uploaded. */
export const MAX_SOURCE_BYTES = 10 * 1024 * 1024;

/**
 * Profile photo on the Profile settings page: choose a picture, crop it to a square, save. The new photo is
 * put straight into the signed-in user, so the header avatar changes without reloading the page.
 */
export function ProfilePhotoCard({ user, onMessage }) {
  const input = useRef(null);
  const [picked, setPicked] = useState(null);
  const [error, setError] = useState('');
  const [removing, setRemoving] = useState(false);
  const hasPhoto = user.avatarVersion != null;

  function handleChange(event) {
    const file = event.target.files?.[0];
    event.target.value = ''; // choosing the same file again must trigger the change again
    if (!file) return;
    setError('');
    if (!ALLOWED_TYPES.includes(file.type)) return setError('Choose a PNG, JPG or WebP photo.');
    if (file.size === 0) return setError(`"${file.name}" is empty.`);
    if (file.size > MAX_SOURCE_BYTES) return setError(`"${file.name}" is larger than ${formatFileSize(MAX_SOURCE_BYTES)}.`);
    return setPicked(file);
  }

  async function apply(blob) {
    const res = await authApi.uploadAvatar(blob);
    useAuthStore.getState().updateUser({ avatarVersion: res.data.user.avatarVersion });
    setPicked(null);
    onMessage?.('Profile photo updated.');
  }

  async function remove() {
    await authApi.removeAvatar();
    useAuthStore.getState().updateUser({ avatarVersion: null });
    onMessage?.('Profile photo removed.');
  }

  return (
    <Card body>
      <h2 className="crm-card-title crm-card-title--icon">
        <span className="crm-card-title__icon">
          <Image aria-hidden />
        </span>
        Profile photo
      </h2>
      <div className="crm-photo-card">
        <span className="crm-photo-card__avatar">
          <UserAvatar user={user} size="7.5rem" />
          {/* A shortcut for the mouse; the "Upload photo" button beside it is the one for keyboards and screen readers. */}
          <button type="button" className="crm-photo-card__camera" tabIndex={-1} aria-hidden="true" onClick={() => input.current?.click()}>
            <Camera />
          </button>
        </span>
        <div className="crm-photo-card__actions">
          <div className="crm-photo-card__who">
            <span className="crm-photo-card__namerow">
              <strong className="crm-photo-card__name">{user.name}</strong>
              {user.emailVerifiedAt ? (
                <span className="crm-photo-card__verified">
                  <CheckLg aria-hidden /> Verified
                </span>
              ) : null}
            </span>
            <span className="crm-photo-card__email">{user.email}</span>
          </div>
          <Form.Control ref={input} type="file" accept={AVATAR_ACCEPT} className="crm-hidden" onChange={handleChange} aria-label="Choose a profile photo" />
          <div className="crm-cluster">
            <Button variant="primary" icon={<Upload aria-hidden />} onClick={() => input.current?.click()}>
              {hasPhoto ? 'Change photo' : 'Upload photo'}
            </Button>
            {hasPhoto ? (
              <Button variant="danger-outline" onClick={() => setRemoving(true)}>
                Remove
              </Button>
            ) : null}
          </div>
          <p className="crm-small crm-muted crm-flush">PNG, JPG or WebP. You will crop it to a square. Without a photo your initials are shown.</p>
        </div>
      </div>
      {error ? (
        <div className="alert alert-danger crm-flush" role="alert">
          {error}
        </div>
      ) : null}

      {picked ? <AvatarCropModal file={picked} onClose={() => setPicked(null)} onApply={apply} /> : null}
      {removing ? (
        <ConfirmDialog
          title="Remove your profile photo?"
          description="Your initials will be shown instead."
          confirmText="Remove photo"
          danger
          onConfirm={remove}
          onClose={() => setRemoving(false)}
        />
      ) : null}
    </Card>
  );
}
