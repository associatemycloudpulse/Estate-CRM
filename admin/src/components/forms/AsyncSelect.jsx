import { useEffect, useId, useMemo, useRef, useState } from 'react';
import Spinner from 'react-bootstrap/Spinner';
import { ChevronDown, X } from 'react-bootstrap-icons';
import { useDebouncedCallback } from '@/hooks/useDebouncedCallback';
import { Button } from '../ui/Button';
import './AsyncSelect.css';

/**
 * Async searchable select. `loadOptions(search, signal)` returns options.
 */
export function AsyncSelect({
  ariaLabel,
  value,
  onChange,
  loadOptions,
  knownOptions = [],
  multiple = false,
  debounceMs = 300,
  minSearchLength = 0,
  noResultsText = 'No results',
  placeholder = 'Select…',
  className = '',
  clearable = true,
  inputProps = {},
}) {
  const listboxId = useId();
  const [active, setActive] = useState(-1); // the option the arrow keys are on
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [options, setOptions] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const abortRef = useRef(null);
  const rootRef = useRef(null);
  const requestSeq = useRef(0);

  const selectedValues = useMemo(() => {
    if (multiple) return Array.isArray(value) ? value : [];
    return value == null ? [] : [value];
  }, [multiple, value]);

  const knownMap = useMemo(() => {
    const map = new Map();
    for (const option of [...knownOptions, ...options]) map.set(option.value, option);
    return map;
  }, [knownOptions, options]);

  async function fetchOptions(query) {
    if (minSearchLength > 0 && query.trim().length < minSearchLength) {
      setOptions([]);
      setLoading(false);
      setError(null);
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = ++requestSeq.current;
    setLoading(true);
    setError(null);
    try {
      const result = await loadOptions(query, controller.signal);
      if (controller.signal.aborted || seq !== requestSeq.current) return;
      setOptions(result ?? []);
      setActive(-1);
    } catch (err) {
      if (controller.signal.aborted || seq !== requestSeq.current) return;
      setError(err);
      setOptions([]);
    } finally {
      if (!controller.signal.aborted && seq === requestSeq.current) setLoading(false);
    }
  }

  const debouncedFetch = useDebouncedCallback((query) => {
    fetchOptions(query);
  }, debounceMs);

  useEffect(() => () => abortRef.current?.abort(), []);

  useEffect(() => {
    if (!open) return undefined;
    function onDocClick(event) {
      if (!rootRef.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [open]);

  function openMenu() {
    if (open) return;
    setOpen(true);
    if (minSearchLength === 0) fetchOptions(search);
  }

  function handleSearchChange(event) {
    const next = event.target.value;
    setSearch(next);
    setOpen(true);
    if (minSearchLength > 0 && next.trim().length < minSearchLength) {
      debouncedFetch.cancel();
      abortRef.current?.abort();
      setOptions([]);
      setError(null);
      setLoading(false);
      return;
    }
    if (debounceMs <= 0) fetchOptions(next);
    else debouncedFetch.run(next);
  }

  function pick(option) {
    if (multiple) {
      const exists = selectedValues.includes(option.value);
      const nextValues = exists ? selectedValues.filter((v) => v !== option.value) : [...selectedValues, option.value];
      const nextOptions = nextValues.map((v) => knownMap.get(v) || (v === option.value ? option : null)).filter(Boolean);
      onChange?.(nextValues, nextOptions);
    } else {
      onChange?.(option.value, option);
      setOpen(false);
      setSearch('');
    }
  }

  function handleKeyDown(event) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) return openMenu();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive((i) => (options.length ? (Math.max(i, step > 0 ? -1 : 0) + step + options.length) % options.length : -1));
    } else if (event.key === 'Enter' && open) {
      event.preventDefault(); // choosing an option must not send the form
      if (options[active]) pick(options[active]);
    } else if (event.key === 'Escape' && open) {
      event.preventDefault();
      event.stopPropagation(); // closes the list, not the dialog around it
      setOpen(false);
    } else if (event.key === 'Tab') {
      setOpen(false);
    }
    return undefined;
  }

  function clear() {
    onChange?.(multiple ? [] : null, multiple ? [] : null);
  }

  const selectedLabels = selectedValues.map((v) => knownMap.get(v)?.label ?? v);
  const canShowResults = minSearchLength === 0 || search.trim().length >= minSearchLength;
  const showEmpty = open && canShowResults && !loading && !error && options.length === 0;

  return (
    <div className={`crm-async-select ${className}`} ref={rootRef}>
      <div className="crm-async-select__control">
        {!multiple && selectedLabels[0] ? <span className="crm-async-select__value">{selectedLabels[0]}</span> : null}
        {multiple && selectedLabels.length ? (
          <div className="crm-async-select__chips">
            {selectedLabels.map((label) => (
              <span key={label} className="crm-async-select__chip">
                {label}
              </span>
            ))}
          </div>
        ) : null}
        <input
          {...inputProps}
          className={`form-control${inputProps['aria-invalid'] ? ' is-invalid' : ''}`}
          role="combobox"
          aria-label={ariaLabel}
          aria-activedescendant={open && options[active] ? `${listboxId}-${active}` : undefined}
          autoComplete="off"
          onClick={openMenu}
          onKeyDown={handleKeyDown}
          aria-expanded={open}
          aria-controls={listboxId}
          aria-autocomplete="list"
          placeholder={selectedLabels.length ? '' : placeholder}
          value={search}
          onChange={handleSearchChange}
          onFocus={openMenu}
        />
        <div className="crm-async-select__actions">
          {clearable && selectedValues.length ? (
            <button type="button" className="crm-async-select__icon-btn" aria-label="Clear" onClick={clear}>
              <X />
            </button>
          ) : null}
          <span className="crm-async-select__icon-btn" aria-hidden="true">
            {loading ? <Spinner animation="border" size="sm" /> : <ChevronDown />}
          </span>
        </div>
      </div>

      {open ? (
        <div id={listboxId} role="listbox" className="crm-async-select__menu">
          {minSearchLength > 0 && search.trim().length < minSearchLength ? (
            <div className="crm-async-select__message">Type at least {minSearchLength} characters to search</div>
          ) : null}
          {error ? (
            <div className="crm-async-select__message" role="alert">
              <p className="crm-async__error">Could not load options</p>
              <Button size="sm" onClick={() => fetchOptions(search)}>
                Try again
              </Button>
            </div>
          ) : null}
          {showEmpty ? <div className="crm-async-select__message">{noResultsText}</div> : null}
          {options.map((option, index) => (
            <button
              key={option.value}
              id={`${listboxId}-${index}`}
              data-active={index === active || undefined}
              ref={index === active ? (el) => el?.scrollIntoView?.({ block: 'nearest' }) : undefined}
              type="button"
              role="option"
              className="crm-async-select__option"
              aria-selected={selectedValues.includes(option.value)}
              onClick={() => pick(option)}
            >
              <span className="crm-async__label">{option.label}</span>
              {option.description ? <span className="crm-async__desc">{option.description}</span> : null}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
