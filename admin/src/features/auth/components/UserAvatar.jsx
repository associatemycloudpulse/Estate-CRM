import { useEffect, useState } from 'react';
import { initialsOf, loadAvatar } from '@/features/auth/avatar';
import './UserAvatar.css';

function useAvatarUrl(version) {
  const [state, setState] = useState({ version: null, url: null });
  useEffect(() => {
    if (version == null) return undefined;
    let cancelled = false;
    loadAvatar(version).then((url) => {
      if (!cancelled) setState({ version, url });
    });
    return () => {
      cancelled = true;
    };
  }, [version]);
  // Only a URL that belongs to the current version is shown, so an old photo never lingers after a change or removal.
  return version != null && state.version === version ? state.url : null;
}

/**
 * Round avatar for a signed-in user: their photo, or their initials when they have none.
 * `size` is a CSS length (default 2rem). The image is decorative: the surrounding button or link carries the name.
 */
export function UserAvatar({ user, size = '2rem', className = '' }) {
  const url = useAvatarUrl(user?.avatarVersion ?? null);
  return (
    <span className={`crm-avatar ${url ? 'crm-avatar--photo' : ''} ${className}`.trim()} style={{ '--crm-avatar-size': size }} aria-hidden="true" data-testid="user-avatar">
      {url ? <img className="crm-avatar__img" src={url} alt="" /> : initialsOf(user)}
    </span>
  );
}
