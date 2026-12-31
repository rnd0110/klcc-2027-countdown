import { describe, expect, it } from 'vitest';
import { defaultPrefs, loadPrefs, PREFS_KEY, V3_KEY, type KeyStore } from '../src/core/prefs';
import { embedUrl } from '../src/features/YouTubeStage';

const store = (data: Record<string, unknown>): KeyStore => ({
  getItem: (k) => (k in data ? JSON.stringify(data[k]) : null),
  setItem: () => {},
});

describe('prefs', () => {
  it('arms every grape mode by default', () => {
    expect(defaultPrefs().grapes).toEqual({ mode: 'spain', prep: true, auto: true, underTable: true });
  });

  it('keeps V1 settings but not V1 grape defaults', () => {
    const p = loadPrefs(store({ [V3_KEY]: { title: 'Mine', muted: true, grapes: { underTable: false, auto: false } } }));
    expect(p.title).toBe('Mine');
    expect(p.muted).toBe(true);
    expect(p.grapes.underTable).toBe(true);
    expect(p.grapes.auto).toBe(true);
  });

  it('respects a choice made in this version', () => {
    expect(loadPrefs(store({ [PREFS_KEY]: { grapes: { underTable: false } } })).grapes.underTable).toBe(false);
  });
});

describe('embedUrl', () => {
  it('omits the origin on a loopback address', () => {
    const url = embedUrl('TidwOi0NMI0', { protocol: 'http:', hostname: '127.0.0.1', origin: 'http://127.0.0.1:4173' });
    expect(url).toMatch(/^https:\/\/www\.youtube\.com\/embed\/TidwOi0NMI0\?/);
    expect(url).not.toContain('origin=');
  });

  it('sends it on localhost', () => {
    expect(embedUrl('TidwOi0NMI0', { protocol: 'http:', hostname: 'localhost', origin: 'http://localhost:4173' })).toContain('origin=');
  });
});
