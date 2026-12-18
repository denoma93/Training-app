import { describe, expect, it } from 'vitest';
import { normalizeTheme } from '../settings';

describe('normalizeTheme', () => {
  it('keeps current themes', () => {
    expect(normalizeTheme('light')).toBe('light');
    expect(normalizeTheme('glass')).toBe('glass');
  });
  it('maps retired themes and auto to the nearest one', () => {
    expect(normalizeTheme('auto')).toBe('dark');
    expect(normalizeTheme('dusk')).toBe('dark');
    expect(normalizeTheme('midday')).toBe('light');
    expect(normalizeTheme('nonsense')).toBe('dark');
  });
});
