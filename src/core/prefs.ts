import type { GrapeMode, PartyConfig } from './types';
import { clampText } from './partyCode';
import { isYouTubeId } from '../features/youtubeId';
import { S } from '../content/strings';

export const PREFS_KEY = 'klcc2027.v4';
/** V1 builds saved grape options with the old defaults, so those are not carried over. */
export const V3_KEY = 'klcc2027.v3';
export const LEGACY_KEY = 'celebration_countdown_v2';

export interface GrapePrefs { mode: GrapeMode; prep: boolean; auto: boolean; underTable: boolean }
export interface Prefs extends PartyConfig { muted: boolean; grapes: GrapePrefs }
export type KeyStore = Pick<Storage, 'getItem' | 'setItem'>;

/** Midnight is fixed, never "next January 1". */
export const defaultTarget = (): number => new Date(2027, 0, 1).getTime();

export function defaultPrefs(): Prefs {
  return {
    title: S.defaultTitle, headline: S.defaultHeadline, targetTime: defaultTarget(), ytVideoId: S.ytPresets[0]![0],
    muted: false, grapes: { mode: 'spain', prep: true, auto: true, underTable: true },
  };
}

function read(store: KeyStore, key: string): Record<string, any> | null {
  try {
    const v = JSON.parse(store.getItem(key) ?? 'null');
    return v && typeof v === 'object' ? v : null;
  } catch {
    return null;
  }
}

export function loadPrefs(store: KeyStore | null): Prefs {
  const p = defaultPrefs();
  if (!store) return p;
  const current = read(store, PREFS_KEY);
  const saved = current ?? read(store, V3_KEY);
  const src = saved ?? read(store, LEGACY_KEY);
  if (!src) return p;
  if (typeof src.title === 'string' && src.title.trim()) p.title = clampText(src.title);
  if (typeof src.headline === 'string' && src.headline.trim()) p.headline = clampText(src.headline);
  if (!saved) return p; // legacy import covers title and headline only
  if (Number.isFinite(src.targetTime)) p.targetTime = src.targetTime;
  if (isYouTubeId(src.ytVideoId)) p.ytVideoId = src.ytVideoId;
  p.muted = src.muted === true;
  const g = current?.grapes;
  if (!g) return p;
  p.grapes = {
    mode: g.mode === 'fast' ? 'fast' : 'spain',
    prep: g.prep !== false, auto: g.auto !== false, underTable: g.underTable !== false,
  };
  return p;
}

export function savePrefs(store: KeyStore | null, p: Prefs): void {
  try { store?.setItem(PREFS_KEY, JSON.stringify(p)); } catch { /* private mode */ }
}
