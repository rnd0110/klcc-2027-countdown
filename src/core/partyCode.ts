import type { PartyConfig } from './types';
import { isYouTubeId } from '../features/youtubeId';

export const MAX_TEXT = 28;
export const clampText = (s: string): string => Array.from(s.trim()).slice(0, MAX_TEXT).join('');

/** Payload `{t,h,ts,yt}`, Base64 of UTF-8 JSON — byte-compatible with the prototype. */
export function encodePartyCode(c: PartyConfig): string {
  const bytes = new TextEncoder().encode(JSON.stringify({ t: c.title, h: c.headline, ts: c.targetTime, yt: c.ytVideoId }));
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

/** Treats the input as untrusted. Returns null when nothing usable is inside. */
export function decodePartyCode(code: string): Partial<PartyConfig> | null {
  const raw = code.trim();
  if (!raw || raw.length > 2000) return null;
  let data: unknown;
  try {
    const bin = atob(raw);
    const bytes = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
    data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    return null;
  }
  if (!data || typeof data !== 'object') return null;
  const d = data as Record<string, unknown>;
  const out: Partial<PartyConfig> = {};
  if (typeof d.t === 'string' && d.t.trim()) out.title = clampText(d.t);
  if (typeof d.h === 'string' && d.h.trim()) out.headline = clampText(d.h);
  if (typeof d.ts === 'number' && Number.isFinite(d.ts) && d.ts > 0) out.targetTime = d.ts;
  if (isYouTubeId(d.yt)) out.ytVideoId = d.yt;
  return Object.keys(out).length ? out : null;
}
