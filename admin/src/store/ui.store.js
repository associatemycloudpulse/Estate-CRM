import { create } from 'zustand';
import { DEFAULT_THEME_ID, themeIdFor } from '@/theme/tokens';
import { isKnownThemeId, modeOfThemeId, normalizeHex, paletteOfThemeId } from '@/theme/customTheme';

const THEME_KEY = 'estate-crm-theme';
const CUSTOM_KEY = 'estate-crm-custom-colors';
const SIDEBAR_KEY = 'estate-crm-sidebar-hidden';

function readStoredSidebarHidden() {
  try {
    return localStorage.getItem(SIDEBAR_KEY) === 'true';
  } catch {
    return false;
  }
}

function readStoredTheme() {
  try {
    const stored = localStorage.getItem(THEME_KEY);
    return isKnownThemeId(stored) ? stored : DEFAULT_THEME_ID;
  } catch {
    return DEFAULT_THEME_ID;
  }
}

/** The saved custom colours `{ accent, secondary }`, or null. Anything that is not a real colour is dropped. */
function readStoredCustom() {
  try {
    const parsed = JSON.parse(localStorage.getItem(CUSTOM_KEY) ?? 'null');
    const accent = normalizeHex(parsed?.accent);
    return accent ? { accent, secondary: normalizeHex(parsed?.secondary) } : null;
  } catch {
    return null;
  }
}

const remember = (key, value) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // ignore quota / private mode
  }
};

export const useUiStore = create((set, get) => ({
  themeId: readStoredTheme(),
  customColors: readStoredCustom(), // used by the 'custom-light' / 'custom-dark' themes
  sidebarCollapsed: false,
  mobileNavOpen: false,
  sidebarHidden: readStoredSidebarHidden(), // desktop only; remembered on this device

  toggleSidebarHidden() {
    const next = !get().sidebarHidden;
    remember(SIDEBAR_KEY, String(next));
    set({ sidebarHidden: next });
  },

  setThemeId(themeId) {
    if (!isKnownThemeId(themeId)) return;
    remember(THEME_KEY, themeId);
    set({ themeId });
  },

  /** Saves the person's own colours. `secondary` may be null to let the app choose a matching one. */
  setCustomColors(colors) {
    const accent = normalizeHex(colors?.accent);
    if (!accent) return;
    const next = { accent, secondary: normalizeHex(colors?.secondary) };
    remember(CUSTOM_KEY, JSON.stringify(next));
    set({ customColors: next });
  },

  /** Switch the palette (espresso / cobalt / pine / custom) and keep the current light or dark mode. */
  setPalette(paletteId) {
    const next = themeIdFor(paletteId, modeOfThemeId(get().themeId));
    // Choosing "custom" before any colours were saved uses the default custom colours, which the settings page lets people change.
    get().setThemeId(next);
  },

  /** Flip between light and dark inside the current palette. */
  toggleMode() {
    const current = get().themeId;
    get().setThemeId(themeIdFor(paletteOfThemeId(current), modeOfThemeId(current) === 'dark' ? 'light' : 'dark'));
  },

  toggleSidebar() {
    set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed }));
  },

  setSidebarCollapsed(collapsed) {
    set({ sidebarCollapsed: Boolean(collapsed) });
  },

  setMobileNavOpen(open) {
    set({ mobileNavOpen: Boolean(open) });
  },
}));
