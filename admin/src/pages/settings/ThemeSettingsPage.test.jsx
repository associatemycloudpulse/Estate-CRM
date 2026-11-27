import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { ThemeSettingsPage } from '@/pages/settings/ThemeSettingsPage';
import { useUiStore } from '@/store/ui.store';
import { renderWithProviders } from '@/test/render';

beforeEach(() => useUiStore.setState({ themeId: 'espresso-light' }));

describe('ThemeSettingsPage', () => {
  it('lists the three themes and marks the active one; Apply starts disabled', () => {
    renderWithProviders(<ThemeSettingsPage />);
    expect(screen.getByRole('button', { name: /Espresso & Copper/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /Cobalt & Ochre/ })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: /Pine & Terracotta/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled();
  });

  it('only changes the app theme after Apply is pressed, and Reset throws the choice away', async () => {
    renderWithProviders(<ThemeSettingsPage />);
    await userEvent.click(screen.getByRole('button', { name: /Pine & Terracotta/ }));
    await userEvent.click(screen.getByRole('button', { name: /^Dark/ }));
    expect(useUiStore.getState().themeId).toBe('espresso-light'); // nothing applied yet

    await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.getByRole('button', { name: /Espresso & Copper/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled();

    await userEvent.click(screen.getByRole('button', { name: /Pine & Terracotta/ }));
    await userEvent.click(screen.getByRole('button', { name: /^Dark/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(useUiStore.getState().themeId).toBe('pine-dark');
    expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled(); // applied: nothing left to apply
  });
});

describe('ThemeSettingsPage: custom colours', () => {
  beforeEach(() => {
    window.localStorage.clear();
    useUiStore.setState({ themeId: 'espresso-light', customColors: null });
  });

  const openCustom = async () => {
    renderWithProviders(<ThemeSettingsPage />);
    await userEvent.click(screen.getByRole('button', { name: /Custom colours/ }));
  };

  it('offers a Custom colours card and shows the editor only when it is chosen', async () => {
    renderWithProviders(<ThemeSettingsPage />);
    expect(screen.getByRole('button', { name: /Custom colours/ })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByLabelText('Main colour picker')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Custom colours/ }));
    expect(screen.getByLabelText('Main colour picker')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Starting colours' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Apply' })).toBeEnabled();
  });

  it('previews light and dark only once, under Appearance', async () => {
    await openCustom();
    expect(screen.queryByText('Light mode')).not.toBeInTheDocument();
    expect(screen.queryByText('Dark mode')).not.toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Light or dark' })).toBeInTheDocument();
  });

  it('takes a colour from a starting swatch or a typed hex, and refuses text that is not a colour', async () => {
    await openCustom();
    const hex = screen.getByLabelText('Main colour');
    await userEvent.clear(hex);
    await userEvent.type(hex, 'blue');
    expect(await screen.findByText('Enter a colour like #7c3aed')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Emerald' }));
    expect(screen.getByLabelText('Main colour')).toHaveValue('#0f7a55');
    expect(screen.queryByText('Enter a colour like #7c3aed')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Emerald' })).toHaveClass('is-active');
  });

  it('opens the colour choices beside the swatch, picks a shade and closes on Escape', async () => {
    await openCustom();
    const swatch = screen.getByRole('button', { name: 'Main colour picker' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await userEvent.click(swatch);
    expect(screen.getByRole('dialog', { name: 'Main colour picker choices' })).toBeInTheDocument();
    fireEvent.change(screen.getByRole('slider', { name: 'Hue' }), { target: { value: '0' } });
    const hex = screen.getByLabelText('Main colour');
    expect(hex.value).toBe('#ed3a3a'); // violet's own shade, now in red
    const before = hex.value;
    screen.getByRole('slider', { name: 'Shade' }).focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(hex.value).not.toBe(before);
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(swatch).toHaveFocus();
  });

  it('chooses a matching second colour by default, and lets the person pick their own', async () => {
    await openCustom();
    const auto = screen.getByLabelText('Choose a matching second colour for me');
    expect(auto).toBeChecked();
    expect(screen.getByLabelText('Second colour picker')).toBeDisabled();
    await userEvent.click(auto);
    expect(screen.getByLabelText('Second colour picker')).toBeEnabled();
    const second = screen.getByLabelText('Second colour');
    await userEvent.clear(second);
    await userEvent.type(second, '#0f766e');
    await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(useUiStore.getState().customColors).toEqual({ accent: '#7c3aed', secondary: '#0f766e' });
  });

  it('applies nothing until Apply, then saves the colours and switches to the custom theme', async () => {
    await openCustom();
    await userEvent.click(screen.getByRole('button', { name: 'Ocean' }));
    expect(useUiStore.getState().themeId).toBe('espresso-light');
    expect(useUiStore.getState().customColors).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /^Dark/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(useUiStore.getState().themeId).toBe('custom-dark');
    expect(useUiStore.getState().customColors).toEqual({ accent: '#1d5fb8', secondary: null });
    expect(window.localStorage.getItem('estate-crm-theme')).toBe('custom-dark');
    expect(JSON.parse(window.localStorage.getItem('estate-crm-custom-colors'))).toEqual({ accent: '#1d5fb8', secondary: null });
    expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled(); // applied: nothing left to apply
  });

  it('marks Custom as the active card, and changing only the colour re-enables Apply', async () => {
    useUiStore.setState({ themeId: 'custom-light', customColors: { accent: '#c2410c', secondary: null } });
    renderWithProviders(<ThemeSettingsPage />);
    expect(screen.getByRole('button', { name: /Custom colours/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByLabelText('Main colour')).toHaveValue('#c2410c');
    expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Violet' }));
    expect(screen.getByRole('button', { name: 'Apply' })).toBeEnabled();
    await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.getByLabelText('Main colour')).toHaveValue('#c2410c');
    expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled();
  });
});

describe('ui store: custom colours', () => {
  beforeEach(() => {
    window.localStorage.clear();
    useUiStore.setState({ themeId: 'espresso-light', customColors: null });
  });

  it('keeps only real colours', () => {
    useUiStore.getState().setCustomColors({ accent: 'nope' });
    expect(useUiStore.getState().customColors).toBeNull();
    useUiStore.getState().setCustomColors({ accent: '#ABC', secondary: 'junk' });
    expect(useUiStore.getState().customColors).toEqual({ accent: '#aabbcc', secondary: null });
  });

  it('flips light and dark inside the custom palette, and moves between palettes keeping the mode', () => {
    const store = useUiStore.getState();
    store.setThemeId('custom-light');
    store.toggleMode();
    expect(useUiStore.getState().themeId).toBe('custom-dark');
    store.setPalette('cobalt');
    expect(useUiStore.getState().themeId).toBe('cobalt-dark');
    store.setPalette('custom');
    expect(useUiStore.getState().themeId).toBe('custom-dark');
    store.setThemeId('custom-purple'); // not a theme: ignored
    expect(useUiStore.getState().themeId).toBe('custom-dark');
  });
});
