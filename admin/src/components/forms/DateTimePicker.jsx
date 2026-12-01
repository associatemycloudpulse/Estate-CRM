import { useLayoutEffect, useRef, useState } from 'react';
import Overlay from 'react-bootstrap/Overlay';
import Popover from 'react-bootstrap/Popover';
import { Calendar3 } from 'react-bootstrap-icons';
import { CalendarPanel, parseTypedDate } from '@/components/forms/DatePicker';
import { formatDisplayDate } from '@/lib/utils/format';
import './DatePicker.css';
import './DateTimePicker.css';

const STEP_MINUTES = 15;
const pad = (n) => String(n).padStart(2, '0');
const SLOTS = Array.from({ length: (24 * 60) / STEP_MINUTES }, (_, i) => `${pad(Math.floor((i * STEP_MINUTES) / 60))}:${pad((i * STEP_MINUTES) % 60)}`);

/** `15:30` as `03:30 PM`. */
const timeLabel = (time) => {
  const [h, m] = time.split(':').map(Number);
  return `${pad(h % 12 || 12)}:${pad(m)} ${h < 12 ? 'AM' : 'PM'}`;
};

/** Reads `2026-12-06T15:30` or a date followed by a time (`06 Dec 2026, 03:30 PM`). Anything incomplete is ''. */
export function parseTypedDateTime(text) {
  const m = /^(.+?)(?:T|,?\s+)(\d{1,2}):(\d{2})\s*([AaPp][Mm])?$/.exec(text.trim());
  if (!m) return '';
  const date = parseTypedDate(m[1]);
  let hours = Number(m[2]);
  const minutes = Number(m[3]);
  const half = m[4]?.toUpperCase();
  if (half) {
    if (hours < 1 || hours > 12) return '';
    hours = (hours % 12) + (half === 'PM' ? 12 : 0);
  }
  return date && hours < 24 && minutes < 60 ? `${date}T${pad(hours)}:${pad(minutes)}` : '';
}

const show = (value) => (value ? `${formatDisplayDate(value.slice(0, 10))}, ${timeLabel(value.slice(11, 16))}` : '');

/** The times of one day. The chosen one (or office hours) is scrolled into view when the popup opens. */
function TimeList({ date, time, min, max, onPick }) {
  const list = useRef(null);
  const times = time && !SLOTS.includes(time) ? [...SLOTS, time].sort() : SLOTS;
  const allowed = (slot) => {
    const value = `${date}T${slot}`;
    return Boolean(date) && (!min || value >= min) && (!max || value <= max);
  };

  useLayoutEffect(() => {
    const box = list.current;
    const target = box.querySelector('[aria-pressed="true"]') ?? box.querySelector('[data-time="09:00"]:not(:disabled)') ?? box.querySelector('button:not(:disabled)');
    if (target) box.scrollTop = target.offsetTop - box.offsetTop - target.offsetHeight;
  }, [date]); // scroll when the day changes, not on every pick

  return (
    <div className="crm-datetime__times">
      <div className="crm-datetime__title">{date ? 'Time' : 'Pick a date first'}</div>
      <div className="crm-datetime__list" ref={list} role="group" aria-label="Time">
        {times.map((slot) => (
          <button key={slot} type="button" data-time={slot} className={`crm-datetime__time${slot === time ? ' is-selected' : ''}`} aria-pressed={slot === time} disabled={!allowed(slot)} onClick={() => onPick(slot)}>
            {timeLabel(slot)}
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * A date-and-time box with the app's own popup. Pick the day, then the time: the box updates at each choice and the popup
 * closes once both are chosen. `value`, `min`, `max` and the value given to `onChange` are `YYYY-MM-DDTHH:mm`.
 */
export function DateTimePicker({ value, onChange, min, max, className = '', ...inputProps }) {
  const box = useRef(null);
  const input = useRef(null);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(null); // the text while the person is typing
  const [date, setDate] = useState(''); // a day chosen before any time
  const day = value ? value.slice(0, 10) : date;
  const time = value ? value.slice(11, 16) : '';

  function openPopup() {
    setOpen(true);
  }

  function close() {
    setOpen(false);
    input.current.focus({ preventScroll: true });
  }

  function pickDate(iso) {
    setDraft(null);
    setDate(iso);
    if (!time) return;
    // Keep the chosen time on the new day, unless that moment is outside the limits.
    const next = `${iso}T${time}`;
    onChange((!min || next >= min) && (!max || next <= max) ? next : '');
  }

  function pickTime(slot) {
    setDraft(null);
    onChange(`${day}T${slot}`);
    close();
  }

  function handleKey(event) {
    if (event.key === 'Escape' && open) {
      event.stopPropagation(); // close the popup only, not the dialog around it
      close();
    } else if (event.key === 'ArrowDown' && !open) {
      event.preventDefault();
      openPopup();
    }
  }

  return (
    <div className="crm-datepicker" ref={box}>
      <input
        {...inputProps}
        ref={input}
        type="text"
        className={`form-control ${className}`}
        placeholder="DD/MM/YYYY, hh:mm AM"
        autoComplete="off"
        value={draft ?? show(value)}
        onChange={(e) => {
          setDraft(e.target.value);
          onChange(parseTypedDateTime(e.target.value));
        }}
        onBlur={() => {
          if (value) setDraft(null);
        }}
        onClick={openPopup}
        onKeyDown={(e) => {
          if (e.key === 'Tab') setOpen(false);
          else handleKey(e);
        }}
      />
      <button type="button" className="crm-datepicker__toggle" aria-label="Open date and time" aria-expanded={open} onClick={() => (open ? setOpen(false) : openPopup())}>
        <Calendar3 aria-hidden="true" />
      </button>
      <Overlay
        show={open}
        target={box}
        placement="bottom-start"
        rootClose
        onHide={(event) => {
          if (!box.current?.contains(event?.target)) setOpen(false);
        }}
      >
        <Popover className="crm-datepicker__popover crm-datetime__popover" aria-label="Date and time" onKeyDown={handleKey}>
          <div className="crm-datetime">
            <CalendarPanel value={day} min={min?.slice(0, 10)} max={max?.slice(0, 10)} onPick={pickDate} />
            <TimeList date={day} time={time} min={min} max={max} onPick={pickTime} />
          </div>
        </Popover>
      </Overlay>
    </div>
  );
}
