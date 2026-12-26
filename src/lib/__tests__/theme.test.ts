import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, normalizeTheme, savedTheme } from '../settings';

afterEach(() => vi.unstubAllGlobals());

describe('normalizeTheme', () => {
  it('keeps current themes', () => {
    expect(normalizeTheme('light')).toBe('light');
    expect(normalizeTheme('dark')).toBe('dark');
    expect(normalizeTheme('glass')).toBe('glass');
  });
  it('defaults to light when there is no saved selection', () => {
    vi.stubGlobal('localStorage', { getItem: () => null });
    expect(DEFAULT_SETTINGS.theme).toBe('light');
    expect(savedTheme()).toBe('light');
    expect(normalizeTheme(undefined)).toBe('light');
  });
  it('uses the previously selected theme at startup', () => {
    vi.stubGlobal('localStorage', { getItem: () => 'dark' });
    expect(savedTheme()).toBe('dark');
    vi.stubGlobal('localStorage', { getItem: () => 'glass' });
    expect(savedTheme()).toBe('glass');
  });
  it('uses light if local storage is unavailable', () => {
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('Unavailable'); } });
    expect(savedTheme()).toBe('light');
  });
  it('maps retired themes and auto to the nearest one', () => {
    expect(normalizeTheme('auto')).toBe('dark');
    expect(normalizeTheme('dusk')).toBe('dark');
    expect(normalizeTheme('midday')).toBe('light');
    expect(normalizeTheme('nonsense')).toBe('dark');
  });
});
