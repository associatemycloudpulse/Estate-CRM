import { useEffect, useState } from 'react';
import Spinner from 'react-bootstrap/Spinner';
import { Search, X } from 'react-bootstrap-icons';
import { useDebouncedCallback } from '@/hooks/useDebouncedCallback';
import { IconButton } from '../ui/Button';
import './SearchBar.css';

/**
 * Debounced search field. Searches after typing pauses, immediately on Enter
 * or clear, and ignores text shorter than `minLength` (except empty clear).
 */
export function SearchBar({
  ariaLabel,
  onSearch,
  debounceMs = 300,
  minLength = 0,
  defaultValue = '',
  value,
  loading = false,
  placeholder = 'Search…',
  className = '',
}) {
  const controlled = value !== undefined;
  const [draft, setDraft] = useState(controlled ? (value ?? '') : defaultValue);
  const [lastSent, setLastSent] = useState(null);

  // Sync the field when the parent resets the applied search.
  useEffect(() => {
    if (!controlled) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- controlled value is an external reset signal
    setDraft(value ?? '');
    setLastSent(null);
  }, [controlled, value]);

  function emit(raw) {
    const next = raw.trim();
    if (next !== '' && next.length < minLength) return;
    if (next === lastSent) return;
    setLastSent(next);
    onSearch?.(next);
  }

  const debounced = useDebouncedCallback((text) => emit(text), debounceMs);

  function handleChange(event) {
    const next = event.target.value;
    setDraft(next);
    if (next === '') {
      debounced.cancel();
      emit('');
      return;
    }
    debounced.run(next);
  }

  function handleKeyDown(event) {
    if (event.key === 'Enter') {
      event.preventDefault();
      debounced.cancel();
      emit(draft);
    }
  }

  function handleClear() {
    setDraft('');
    debounced.cancel();
    emit('');
  }

  return (
    <form
      role="search"
      className={`crm-search ${className}`}
      onSubmit={(event) => {
        event.preventDefault();
        debounced.cancel();
        emit(draft);
      }}
    >
      <div className={`crm-search__field${draft ? ' has-clear' : ''}${loading ? ' is-loading' : ''}`}>
        <span className="crm-search__icon" aria-hidden="true">
          {loading ? <Spinner animation="border" size="sm" /> : <Search size={16} />}
        </span>
        <input
          type="search"
          className="crm-search__input"
          aria-label={ariaLabel}
          aria-busy={loading || undefined}
          placeholder={placeholder}
          value={draft}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
        />
        {draft ? (
          <IconButton label="Clear search" icon={<X size={14} />} onClick={handleClear} className="crm-search__clear" />
        ) : null}
      </div>
    </form>
  );
}
