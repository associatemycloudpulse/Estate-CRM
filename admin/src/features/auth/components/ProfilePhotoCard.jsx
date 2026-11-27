import { useRef, useState } from 'react';
import { Camera, CheckLg, Trash, Upload } from 'react-bootstrap-icons';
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
  const [dragging, setDragging] = useState(false);
  const hasPhoto = user.avatarVersion != null;

  function handleChange(event) {
    const file = event.target.files?.[0];
    event.target.value = ''; // choosing the same file again must trigger the change again
    choose(file);
  }

  /** A photo from the file dialog or dropped on the card: checked, then opened for cropping. */
  function choose(file) {
    if (!file) return;
    setError('');
    if (!ALLOWED_TYPES.includes(file.type)) return setError('Choose a PNG, JPG or WebP photo.');
    if (file.size === 0) return setError(`"${file.name}" is empty.`);
    if (file.size > MAX_SOURCE_BYTES) return setError(`"${file.name}" is larger than ${formatFileSize(MAX_SOURCE_BYTES)}.`);
    return setPicked(file);
  }

  const carriesFiles = (event) => Array.from(event.dataTransfer?.types ?? []).includes('Files');
  const dropHandlers = {
    onDragOver: (event) => {
      if (!carriesFiles(event)) return;
      event.preventDefault();
      setDragging(true);
    },
    onDragLeave: (event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setDragging(false);
    },
    onDrop: (event) => {
      if (!carriesFiles(event)) return;
      event.preventDefault();
      setDragging(false);
      choose(event.dataTransfer.files[0]);
    },
  };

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
    <Card body className="crm-photo">
      <h2 className="visually-hidden">Profile photo</h2>
      <div className={`crm-photo-card${dragging ? ' is-dragging' : ''}`} {...dropHandlers}>
        <div className="crm-photo-card__banner" aria-hidden="true" />
        <div className="crm-photo-card__body">
          <span className="crm-photo-card__avatar">
            <UserAvatar user={user} size="6rem" />
            {/* A shortcut for the mouse; the "Upload photo" button beside it is the one for keyboards and screen readers. */}
            <button type="button" className="crm-photo-card__camera" tabIndex={-1} aria-hidden="true" onClick={() => input.current?.click()}>
              <Camera />
            </button>
          </span>
          <div className="crm-photo-card__who">
            <span className="crm-photo-card__namerow">
              <strong className="crm-photo-card__name">{user.name}</strong>
              {user.emailVerifiedAt ? (
                <span className="crm-photo-card__verified">
                  <CheckLg aria-hidden /> Verified
                </span>
              ) : null}
            </span>
            {user.roleName ? <span className="crm-photo-card__role">{user.roleName}</span> : null}
            <span className="crm-photo-card__email">{user.email}</span>
          </div>
          <div className="crm-photo-card__actions">
            <Form.Control ref={input} type="file" accept={AVATAR_ACCEPT} className="crm-hidden" onChange={handleChange} aria-label="Choose a profile photo" />
            <div className="crm-photo-card__buttons">
              <Button variant="primary" icon={<Upload aria-hidden />} onClick={() => input.current?.click()}>
                {hasPhoto ? 'Change photo' : 'Upload photo'}
              </Button>
              {hasPhoto ? (
                <Button variant="danger-outline" icon={<Trash aria-hidden />} onClick={() => setRemoving(true)}>
                  Remove
                </Button>
              ) : null}
            </div>
            <p className="crm-photo-card__hint">{dragging ? 'Drop the photo to crop it.' : 'Drag a photo here, or upload. PNG, JPG or WebP.'}</p>
          </div>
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
