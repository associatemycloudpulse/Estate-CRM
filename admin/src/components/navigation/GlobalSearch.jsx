import { useEffect, useRef, useState } from 'react';
import { Search } from 'react-bootstrap-icons';
import { useNavigate } from 'react-router-dom';
import { ROUTES } from '@/constants/routePaths';

/**
 * Header search box. Searching takes you to the Leads list filtered by what you typed (name, code, phone or email).
 * Press "/" anywhere outside a text field to jump to it. Shown only to users who can see leads (see Header).
 */
export function GlobalSearch() {
  const navigate = useNavigate();
  const input = useRef(null);
  const [value, setValue] = useState('');

  useEffect(() => {
    function onKey(event) {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
      const tag = event.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || event.target?.isContentEditable) return;
      event.preventDefault();
      input.current?.focus();
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  function handleSubmit(event) {
    event.preventDefault();
    const term = value.trim();
    navigate(term ? `${ROUTES.leads}?search=${encodeURIComponent(term)}` : ROUTES.leads);
    input.current?.blur();
  }

  return (
    <form className="crm-global-search" role="search" onSubmit={handleSubmit}>
      <Search aria-hidden="true" className="crm-global-search__icon" />
      <input
        ref={input}
        type="search"
        className="crm-global-search__input"
        placeholder="Search leads…  ( / )"
        aria-label="Search leads"
        value={value}
        maxLength={100}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            setValue('');
            e.currentTarget.blur();
          }
        }}
      />
    </form>
  );
}
