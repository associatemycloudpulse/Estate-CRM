import { useState } from 'react';
import Card from 'react-bootstrap/Card';
import Form from 'react-bootstrap/Form';
import { Check2, CheckCircle, ExclamationTriangle, Moon, Sun } from 'react-bootstrap-icons';
import { Button, FormField, PageHeader } from '@/components/ui';
import { useUiStore } from '@/store/ui.store';
import {
  CUSTOM_PALETTE_ID,
  CUSTOM_PRESETS,
  DEFAULT_CUSTOM_COLORS,
  buildCustomTheme,
  modeOfThemeId,
  normalizeHex,
  paletteOfThemeId,
  readability,
  resolveCustomColors,
} from '@/theme/customTheme';
import { PALETTES, themeIdFor, themes } from '@/theme/tokens';
import './ThemeSettingsPage.css';

const MODES = [
  ['light', 'Light', 'Bright surfaces, best in daylight', Sun],
  ['dark', 'Dark', 'Deeper surfaces that are easier on the eyes at night', Moon],
];

/** A small mock of the app (sidebar, header, cards, button) in the given theme, so people can see the result before applying. */
function Preview({ theme }) {
  return (
    <div className="crm-theme-preview" aria-hidden="true" style={{ background: theme.canvas, borderColor: theme.border }}>
      <div className="crm-theme-preview__side" style={{ background: theme.sidebar, borderColor: theme.border }}>
        <i style={{ background: theme.accent }} />
        <i style={{ background: theme.border }} />
        <i style={{ background: theme.border }} />
      </div>
      <div className="crm-theme-preview__main">
        <div className="crm-theme-preview__bar" style={{ background: theme.surface, borderColor: theme.border }}>
          <i style={{ background: theme.text }} />
          <b style={{ background: theme.accent }} />
        </div>
        <div className="crm-theme-preview__cards">
          <div style={{ background: theme.surface, borderColor: theme.border }}>
            <i style={{ background: theme.accent }} />
            <i style={{ background: theme.textMuted }} />
          </div>
          <div style={{ background: theme.surface, borderColor: theme.border }}>
            <i style={{ background: theme.secondary }} />
            <i style={{ background: theme.textMuted }} />
          </div>
        </div>
      </div>
    </div>
  );
}

/** One colour: a picker and a hex box that stay in step. A half-typed value is kept until it becomes a real colour. */
function ColourField({ label, value, onChange, disabled = false }) {
  const [text, setText] = useState(value);
  const [shown, setShown] = useState(value);
  // Follow outside changes (a preset, Reset) without fighting the person who is typing.
  if (shown !== value) {
    setShown(value);
    setText(value);
  }
  const valid = normalizeHex(text) !== null;
  return (
    <FormField label={label} error={valid ? undefined : 'Enter a colour like #7c3aed'} className="crm-form-field--flush">
      {(aria) => (
        <div className="crm-colour-field">
          <input
            type="color"
            aria-label={`${label} picker`}
            className="crm-colour-field__swatch"
            value={normalizeHex(value) ?? '#000000'}
            disabled={disabled}
            onChange={(e) => onChange(e.target.value)}
          />
          <Form.Control
            {...aria}
            value={text}
            disabled={disabled}
            spellCheck={false}
            maxLength={7}
            onChange={(e) => {
              setText(e.target.value);
              const hex = normalizeHex(e.target.value);
              if (hex) {
                setShown(hex); // our own change: do not rewrite what the person is still typing
                onChange(hex);
              }
            }}
          />
        </div>
      )}
    </FormField>
  );
}

function Readability({ title, theme }) {
  const rows = readability(theme);
  const allOk = rows.every((r) => r.ok);
  return (
    <div className="crm-readability" aria-label={`${title} readability`}>
      <div className="crm-readability__head">
        {allOk ? <CheckCircle aria-hidden className="crm-success" /> : <ExclamationTriangle aria-hidden className="crm-warning" />}
        <strong>{title}</strong>
        <span className="visually-hidden">{allOk ? 'Everything readable' : 'Some pairs are tight'}</span>
      </div>
      <ul className="crm-readability__list">
        {rows.map((r) => (
          <li key={r.label}>
            <span>{r.label}</span>
            <span className={r.ok ? 'crm-num' : 'crm-num crm-danger'}>{r.ratio}:1</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Settings > Theme. People pick a palette (or make their own from one or two colours) and light / dark, see a preview, and
 * nothing changes in the app until they press Apply. Custom colours get a full light and dark theme built automatically:
 * button text, links, muted text and surfaces are all kept readable. The applied theme is remembered on this device.
 */
export function ThemeSettingsPage() {
  const themeId = useUiStore((s) => s.themeId);
  const saved = useUiStore((s) => s.customColors);
  const setThemeId = useUiStore((s) => s.setThemeId);
  const setCustomColors = useUiStore((s) => s.setCustomColors);

  const appliedPalette = paletteOfThemeId(themeId);
  const appliedMode = modeOfThemeId(themeId);
  const savedColors = { accent: saved?.accent ?? DEFAULT_CUSTOM_COLORS.accent, secondary: saved?.secondary ?? null };

  const [draft, setDraft] = useState({ palette: appliedPalette, mode: appliedMode, ...savedColors });
  const [justApplied, setJustApplied] = useState(false);

  const colours = { accent: draft.accent, secondary: draft.secondary };
  const resolved = resolveCustomColors(colours);
  const customChanged = draft.palette === CUSTOM_PALETTE_ID && (draft.accent !== savedColors.accent || draft.secondary !== savedColors.secondary);
  const changed = draft.palette !== appliedPalette || draft.mode !== appliedMode || customChanged;
  const pick = (next) => {
    setDraft((d) => ({ ...d, ...next }));
    setJustApplied(false);
  };

  const previewOf = (paletteId, mode) => (paletteId === CUSTOM_PALETTE_ID ? buildCustomTheme(colours, mode) : themes[themeIdFor(paletteId, mode)]);
  const palettes = [...PALETTES, { id: CUSTOM_PALETTE_ID, name: 'Custom colours', swatch: resolved.accent }];

  function apply() {
    if (draft.palette === CUSTOM_PALETTE_ID) setCustomColors(colours);
    setThemeId(themeIdFor(draft.palette, draft.mode));
    setJustApplied(true);
  }

  function reset() {
    pick({ palette: appliedPalette, mode: appliedMode, ...savedColors });
  }

  return (
    <div className="crm-stack crm-stack--lg">
      <PageHeader title="Theme" subtitle="Choose how Estate CRM looks, then press Apply. The theme is used on every page." />

      <Card body className="crm-stack">
        <h2 className="crm-card-title">Colour theme</h2>
        <div className="crm-theme-grid" role="group" aria-label="Colour theme">
          {palettes.map((palette) => {
            const preview = previewOf(palette.id, draft.mode);
            const selected = palette.id === draft.palette;
            return (
              <button key={palette.id} type="button" className="crm-theme-option" aria-pressed={selected} onClick={() => pick({ palette: palette.id })}>
                <Preview theme={preview} />
                <div className="crm-theme-option__name">
                  {palette.name}
                  {palette.id === appliedPalette ? <span className="crm-theme-option__badge">Active</span> : null}
                </div>
                <p className="crm-theme-option__tag">{palette.id === CUSTOM_PALETTE_ID ? 'Pick your own colours' : preview.tagline}</p>
              </button>
            );
          })}
        </div>
      </Card>

      {draft.palette === CUSTOM_PALETTE_ID ? (
        <Card body className="crm-stack" aria-label="Custom colours">
          <h2 className="crm-card-title">Your colours</h2>
          <p className="crm-muted crm-flush">
            Pick a main colour. Buttons, links and highlights use it, and the light and dark themes are built from it automatically. Button text
            switches between white and dark to stay readable on whatever colour you choose.
          </p>
          <div className="crm-custom-grid">
            <div className="crm-stack">
              <ColourField label="Main colour" value={draft.accent} onChange={(accent) => pick({ accent })} />
              <div className="crm-preset-row" role="group" aria-label="Starting colours">
                {CUSTOM_PRESETS.map((p) => (
                  <button
                    key={p.name}
                    type="button"
                    className={`crm-preset ${normalizeHex(p.accent) === normalizeHex(draft.accent) ? 'is-active' : ''}`}
                    style={{ background: p.accent }}
                    aria-label={p.name}
                    title={p.name}
                    onClick={() => pick({ accent: p.accent })}
                  />
                ))}
              </div>
            </div>
            <div className="crm-stack">
              <Form.Check
                type="checkbox"
                id="auto-secondary"
                label="Choose a matching second colour for me"
                checked={draft.secondary === null}
                onChange={(e) => pick({ secondary: e.target.checked ? null : resolved.secondary })}
              />
              <ColourField label="Second colour" value={draft.secondary ?? resolved.secondary} disabled={draft.secondary === null} onChange={(secondary) => pick({ secondary })} />
              <p className="crm-small crm-muted crm-flush">Used in charts and secondary highlights.</p>
            </div>
          </div>

          <div className="crm-custom-preview">
            {MODES.map(([mode, label]) => {
              const built = buildCustomTheme(colours, mode);
              return (
                <div key={mode}>
                  <div className="crm-small crm-muted crm-mb-2">{label} mode</div>
                  <Preview theme={built} />
                  <Readability title={`${label} mode`} theme={built} />
                </div>
              );
            })}
          </div>
        </Card>
      ) : null}

      <Card body className="crm-stack">
        <h2 className="crm-card-title">Appearance</h2>
        <div className="crm-theme-grid crm-theme-grid--two" role="group" aria-label="Light or dark">
          {MODES.map(([mode, label, hint, Icon]) => (
            <button key={mode} type="button" className="crm-theme-option" aria-pressed={draft.mode === mode} onClick={() => pick({ mode })}>
              <Preview theme={previewOf(draft.palette, mode)} />
              <div className="crm-theme-option__name">
                <span className="d-inline-flex align-items-center gap-2">
                  <Icon aria-hidden /> {label}
                </span>
                {mode === appliedMode ? <span className="crm-theme-option__badge">Active</span> : null}
              </div>
              <p className="crm-theme-option__tag">{hint}</p>
            </button>
          ))}
        </div>
      </Card>

      <div className="crm-form-actions crm-theme-actions">
        {justApplied && !changed ? (
          <span className="crm-small crm-muted" role="status">
            Theme applied.
          </span>
        ) : null}
        <Button size="lg" onClick={reset} disabled={!changed}>
          Reset
        </Button>
        <Button size="lg" onClick={reset} disabled={!changed}>
          Cancel
        </Button>
        <Button variant="primary" size="lg" onClick={apply} disabled={!changed} icon={<Check2 aria-hidden />}>
          Apply
        </Button>
      </div>
    </div>
  );
}
