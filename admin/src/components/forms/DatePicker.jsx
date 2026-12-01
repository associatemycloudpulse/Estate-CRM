import { useLayoutEffect, useRef, useState } from 'react';
import Overlay from 'react-bootstrap/Overlay';
import Popover from 'react-bootstrap/Popover';
import { Calendar3, ChevronLeft, ChevronRight } from 'react-bootstrap-icons';
import { formatDisplayDate, toIsoDate } from '@/lib/utils/format';
import './DatePicker.css';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const YEARS_AROUND = 10;
const SEARCH_DAYS = 3700; // about ten years

/** `YYYY-MM-DD` for a real calendar day, else ''. */
const isoOf = (year, month, day) => {
  const d = new Date(year, month - 1, day);
  return d.getFullYear() === year && d.getMonth() === month - 1 && d.getDate() === day ? toIsoDate(d) : '';
};

/** Reads what a person types: 2026-12-01, 01/12/2026, 01-12-2026 or 01 Dec 2026. Anything incomplete is ''. */
export function parseTypedDate(text) {
  const value = text.trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(value);
  if (m) return isoOf(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(value);
  if (m) return isoOf(Number(m[3]), Number(m[2]), Number(m[1]));
  m = /^(\d{1,2})[ -]([A-Za-z]{3,9})[ -](\d{4})$/.exec(value);
  if (!m) return '';
  const month = MONTHS.findIndex((name) => name.toLowerCase().startsWith(m[2].toLowerCase()));
  return month < 0 ? '' : isoOf(Number(m[3]), month + 1, Number(m[1]));
}

const monthOf = (iso) => ({ year: Number(iso.slice(0, 4)), month: Number(iso.slice(5, 7)) - 1 });
const dateOf = (iso) => new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
const weekdayOf = (iso) => (dateOf(iso).getDay() + 6) % 7; // Monday first
const addDays = (iso, days) => {
  const d = dateOf(iso);
  d.setDate(d.getDate() + days);
  return toIsoDate(d);
};
/** The same day of another month, or that month's last day when it is shorter. */
const addMonths = (iso, months) => {
  const d = dateOf(iso);
  const last = new Date(d.getFullYear(), d.getMonth() + months + 1, 0).getDate();
  return toIsoDate(new Date(d.getFullYear(), d.getMonth() + months, Math.min(d.getDate(), last)));
};

/** Where a key takes the focus, from the day that has it. */
const KEY_MOVES = {
  ArrowLeft: (iso) => addDays(iso, -1),
  ArrowRight: (iso) => addDays(iso, 1),
  ArrowUp: (iso) => addDays(iso, -7),
  ArrowDown: (iso) => addDays(iso, 7),
  Home: (iso) => addDays(iso, -weekdayOf(iso)),
  End: (iso) => addDays(iso, 6 - weekdayOf(iso)),
  PageUp: (iso) => addMonths(iso, -1),
  PageDown: (iso) => addMonths(iso, 1),
};

/**
 * The month grid. Choosing a month or a year shows its days at once; days outside `min` / `max` cannot be chosen, except
 * those listed in `alsoAllow`. Arrow keys, Home, End, Page Up and Page Down move between the days.
 */
export function CalendarPanel({ value, min, max, alsoAllow = [], autoFocus, onPick }) {
  const today = toIsoDate(new Date());
  const extra = alsoAllow.filter(Boolean);
  const allowed = (iso) => extra.includes(iso) || ((!min || iso >= min) && (!max || iso <= max));
  const earliest = min && [min, ...extra].sort()[0];
  const [initial] = useState(() => value || (min && today < min ? min : max && today > max ? max : today));
  const [view, setView] = useState(() => monthOf(initial));
  const [cursor, setCursor] = useState(initial); // the day the keyboard is on
  const panel = useRef(null);
  const wantsFocus = useRef(autoFocus);

  useLayoutEffect(() => {
    if (!wantsFocus.current) return;
    wantsFocus.current = false;
    // `preventScroll`: the popover may not be placed yet, and focusing it must not move the page.
    panel.current.querySelector('[data-day][tabindex="0"]')?.focus({ preventScroll: true });
  });

  const thisYear = Number(today.slice(0, 4));
  const firstYear = Math.min(earliest ? Number(earliest.slice(0, 4)) : thisYear - YEARS_AROUND, view.year);
  const lastYear = Math.max(max ? Number(max.slice(0, 4)) : thisYear + YEARS_AROUND, view.year);
  const years = Array.from({ length: lastYear - firstYear + 1 }, (_, i) => firstYear + i);

  const keyOf = (year, month) => `${year}-${String(month + 1).padStart(2, '0')}`;
  const monthAllowed = (year, month) => (!earliest || keyOf(year, month) >= earliest.slice(0, 7)) && (!max || keyOf(year, month) <= max.slice(0, 7));
  /** Moves the view, staying inside the months that have a day to choose. */
  const show = (year, month) => {
    const d = new Date(year, month, 1);
    let iso = toIsoDate(d);
    if (earliest && iso.slice(0, 7) < earliest.slice(0, 7)) iso = earliest;
    if (max && iso.slice(0, 7) > max.slice(0, 7)) iso = max;
    setView(monthOf(iso));
  };

  const offset = (new Date(view.year, view.month, 1).getDay() + 6) % 7; // Monday first
  const days = Array.from({ length: 42 }, (_, i) => new Date(view.year, view.month, i - offset + 1));
  // Only one day is in the Tab order: the keyboard's day, or the first open day of the month on show.
  const inView = (iso) => iso.slice(0, 7) === keyOf(view.year, view.month);
  const tabDay = inView(cursor) && allowed(cursor) ? cursor : days.map(toIsoDate).find((iso) => inView(iso) && allowed(iso));

  function handleGridKey(event) {
    const from = event.target.dataset.day;
    const move = KEY_MOVES[event.key];
    if (!from || !move) return;
    event.preventDefault();
    const target = move(from);
    // Arrows carry on past closed days; the longer jumps come back to the nearest open day.
    const onward = target > from ? 1 : -1;
    const step = event.key.startsWith('Arrow') ? onward : -onward;
    for (let i = 0; i < SEARCH_DAYS; i += 1) {
      const iso = addDays(target, step * i);
      if (!allowed(iso)) continue;
      wantsFocus.current = true;
      setCursor(iso);
      setView(monthOf(iso));
      return;
    }
  }

  return (
    <div className="crm-datepicker__panel" ref={panel}>
      <div className="crm-datepicker__head">
        <button type="button" className="crm-datepicker__nav" aria-label="Previous month" disabled={!monthAllowed(view.month ? view.year : view.year - 1, (view.month + 11) % 12)} onClick={() => show(view.year, view.month - 1)}>
          <ChevronLeft aria-hidden="true" />
        </button>
        <select className="crm-datepicker__select" aria-label="Month" value={view.month} onChange={(e) => show(view.year, Number(e.target.value))}>
          {MONTHS.map((name, month) => (
            <option key={name} value={month} disabled={!monthAllowed(view.year, month)}>
              {name}
            </option>
          ))}
        </select>
        <select className="crm-datepicker__select" aria-label="Year" value={view.year} onChange={(e) => show(Number(e.target.value), view.month)}>
          {years.map((year) => (
            <option key={year} value={year}>
              {year}
            </option>
          ))}
        </select>
        <button type="button" className="crm-datepicker__nav" aria-label="Next month" disabled={!monthAllowed(view.month === 11 ? view.year + 1 : view.year, (view.month + 1) % 12)} onClick={() => show(view.year, view.month + 1)}>
          <ChevronRight aria-hidden="true" />
        </button>
      </div>
      <div className="crm-datepicker__grid" onKeyDown={handleGridKey}>
        {WEEKDAYS.map((d) => (
          <span key={d} className="crm-datepicker__dow" aria-hidden="true">
            {d}
          </span>
        ))}
        {days.map((day) => {
          const iso = toIsoDate(day);
          const outside = day.getMonth() !== view.month;
          return (
            <button
              key={iso}
              type="button"
              data-day={iso}
              tabIndex={iso === tabDay ? 0 : -1}
              className={`crm-datepicker__day${outside ? ' is-outside' : ''}${iso === today ? ' is-today' : ''}${iso === value ? ' is-selected' : ''}`}
              aria-label={formatDisplayDate(iso)}
              aria-pressed={iso === value}
              disabled={!allowed(iso)}
              onClick={() => onPick(iso)}
            >
              {day.getDate()}
            </button>
          );
        })}
      </div>
      <div className="crm-datepicker__foot">
        <button type="button" className="crm-datepicker__today" disabled={!allowed(today)} onClick={() => onPick(today)}>
          Today
        </button>
      </div>
    </div>
  );
}

/** Keeps Tab inside the open calendar, which sits at the end of the page and would otherwise lose the focus. */
function keepTabInside(event) {
  const stops = [...event.currentTarget.querySelectorAll('button, select')].filter((el) => !el.disabled && el.tabIndex >= 0);
  const first = stops[0];
  const last = stops[stops.length - 1];
  if (document.activeElement !== (event.shiftKey ? first : last)) return;
  event.preventDefault();
  (event.shiftKey ? last : first).focus();
}

/**
 * A date box with the app's own calendar, so it looks and behaves the same in every browser. `value`, `min`, `max` and the
 * value given to `onChange` are `YYYY-MM-DD` ('' while the box is empty or half typed). `alsoAllow` lists days that stay
 * open outside `min` / `max`. `className` goes to the box, `wrapperClassName` to the element around it.
 */
export function DatePicker({ value, onChange, min, max, alsoAllow = [], size, className = '', wrapperClassName = '', ...inputProps }) {
  const box = useRef(null);
  const input = useRef(null);
  const popover = useRef(null);
  const [open, setOpen] = useState(false);
  const [byKeyboard, setByKeyboard] = useState(false); // whether opening moves the focus into the calendar
  const [draft, setDraft] = useState(null); // the text while the person is typing
  const [seen, setSeen] = useState({ value, sent: value });

  // A value changed from outside (a reset, a quick period) replaces whatever was typed.
  if (seen.value !== value) {
    if (value !== seen.sent) setDraft(null);
    setSeen({ value, sent: value });
  }

  function send(iso) {
    setSeen((s) => ({ ...s, sent: iso }));
    onChange(iso);
  }

  function show(focusCalendar) {
    setByKeyboard(focusCalendar);
    setOpen(true);
  }

  function closeToInput() {
    setOpen(false);
    input.current.focus({ preventScroll: true });
  }

  function pick(iso) {
    setDraft(null);
    send(iso);
    closeToInput();
  }

  function handleEscape(event) {
    event.stopPropagation(); // close the calendar only, not the dialog around it
    closeToInput();
  }

  function handleInputKey(event) {
    if (event.key === 'Escape' && open) handleEscape(event);
    else if (event.key === 'Tab') setOpen(false);
    else if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (open) popover.current?.querySelector('[data-day][tabindex="0"]')?.focus();
      else show(true);
    }
  }

  function handleCalendarKey(event) {
    if (event.key === 'Escape') handleEscape(event);
    else if (event.key === 'Tab') keepTabInside(event);
  }

  return (
    <div className={`crm-datepicker ${wrapperClassName}`} ref={box}>
      <input
        {...inputProps}
        ref={input}
        type="text"
        className={`form-control${size ? ` form-control-${size}` : ''} ${className}`}
        placeholder="DD/MM/YYYY"
        autoComplete="off"
        value={draft ?? formatDisplayDate(value)}
        onChange={(e) => {
          setDraft(e.target.value);
          send(parseTypedDate(e.target.value));
        }}
        onBlur={() => {
          if (value) setDraft(null); // a complete date is shown in the usual format; unfinished text stays to be fixed
        }}
        onClick={() => show(false)}
        onKeyDown={handleInputKey}
      />
      <button type="button" className="crm-datepicker__toggle" aria-label="Open calendar" aria-expanded={open} onClick={() => (open ? setOpen(false) : show(true))}>
        <Calendar3 aria-hidden="true" />
      </button>
      <Overlay
        show={open}
        target={box}
        placement="bottom-end"
        rootClose
        onHide={(event) => {
          if (!box.current?.contains(event?.target)) setOpen(false); // the box and its button handle their own clicks
        }}
      >
        <Popover ref={popover} className="crm-datepicker__popover" aria-label="Calendar" onKeyDown={handleCalendarKey}>
          <CalendarPanel value={value} min={min} max={max} alsoAllow={alsoAllow} autoFocus={byKeyboard} onPick={pick} />
        </Popover>
      </Overlay>
    </div>
  );
}
