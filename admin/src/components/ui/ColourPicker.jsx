import { useEffect, useRef, useState } from 'react';
import { normalizeHex } from '@/theme/customTheme';
import './ColourPicker.css';

const clamp = (v) => Math.max(0, Math.min(1, v));

/** `#rrggbb` -> hue 0-360, saturation and brightness 0-1. */
function hexToHsv(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  let h = 0;
  if (d) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
  }
  return { h: (h * 60 + 360) % 360, s: max ? d / max : 0, v: max };
}

function hsvToHex({ h, s, v }) {
  const channel = (n) => {
    const k = (n + h / 60) % 6;
    return Math.round((v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255);
  };
  return `#${[5, 3, 1].map((n) => channel(n).toString(16).padStart(2, '0')).join('')}`;
}

/** The open panel: a shade square and a hue slider. It keeps its own hue, which black and grey would otherwise lose. */
function Panel({ label, value, onChange }) {
  const [hsv, setHsv] = useState(() => hexToHsv(value));
  if (hsvToHex(hsv) !== value) setHsv(hexToHsv(value)); // changed from outside (typed, or a starting swatch)

  const set = (next) => {
    const merged = { ...hsv, ...next };
    setHsv(merged);
    onChange(hsvToHex(merged));
  };
  const fromPointer = (e) => {
    const box = e.currentTarget.getBoundingClientRect();
    if (!box.width || !box.height) return;
    set({ s: clamp((e.clientX - box.left) / box.width), v: 1 - clamp((e.clientY - box.top) / box.height) });
  };
  const fromKey = (e) => {
    const step = { ArrowLeft: [-0.02, 0], ArrowRight: [0.02, 0], ArrowUp: [0, 0.02], ArrowDown: [0, -0.02] }[e.key];
    if (!step) return;
    e.preventDefault(); // the arrows move the marker, not the page
    set({ s: clamp(hsv.s + step[0]), v: clamp(hsv.v + step[1]) });
  };

  return (
    <div className="crm-picker__panel" role="dialog" aria-label={`${label} choices`}>
      <div
        className="crm-picker__shade"
        role="slider"
        tabIndex={0}
        aria-label="Shade"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(hsv.s * 100)}
        aria-valuetext={`Saturation ${Math.round(hsv.s * 100)}%, brightness ${Math.round(hsv.v * 100)}%`}
        style={{ backgroundColor: `hsl(${hsv.h} 100% 50%)` }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture?.(e.pointerId);
          fromPointer(e);
        }}
        onPointerMove={(e) => {
          if (e.buttons === 1) fromPointer(e);
        }}
        onKeyDown={fromKey}
      >
        <span className="crm-picker__marker" style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, background: value }} />
      </div>
      <input type="range" className="crm-picker__hue" min={0} max={359} aria-label="Hue" value={Math.round(hsv.h) % 360} onChange={(e) => set({ h: Number(e.target.value) })} />
    </div>
  );
}

/**
 * A colour swatch that opens its choices right beside itself. The browser's own colour window is not used: the system
 * places it in a corner of the screen, far from the field.
 */
export function ColourPicker({ label, value, onChange, disabled = false }) {
  const [open, setOpen] = useState(false);
  const root = useRef(null);
  const button = useRef(null);
  const colour = normalizeHex(value) ?? '#000000';
  const showing = open && !disabled;

  useEffect(() => {
    if (!showing) return undefined;
    const outside = (e) => {
      if (!root.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [showing]);

  return (
    <div
      className="crm-picker"
      ref={root}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !showing) return;
        e.stopPropagation();
        setOpen(false);
        button.current?.focus();
      }}
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <button
        type="button"
        ref={button}
        className="crm-picker__swatch"
        style={{ '--crm-picked': colour }}
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={showing}
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
      />
      {showing ? <Panel label={label} value={colour} onChange={onChange} /> : null}
    </div>
  );
}
