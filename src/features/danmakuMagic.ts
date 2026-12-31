import type { PaletteId, ShellType } from '../core/types';

/**
 * Easter-egg effects triggered by celebratory keywords typed into the Danmaku input bar.
 * Pure matching lives here; the caller decides how to render each effect.
 */
export type DanmakuMagicEffect =
  | { kind: 'salvo'; shell: ShellType; palette: PaletteId; count: number; label: string }
  | { kind: 'towerIgnite'; intense: boolean; label: string }
  | { kind: 'towerBarrage'; count: number; label: string };

interface MagicRule {
  keywords: readonly string[];
  effect: DanmakuMagicEffect;
}

// Order matters: the first rule whose keyword appears in the text wins.
// Keywords are stored lowercased so they can be compared against normalized input.
const RULES: readonly MagicRule[] = [
  {
    keywords: ['2027', '新年快樂', '新年快乐', 'happy new year', 'selamat tahun baru'],
    effect: { kind: 'salvo', shell: 'mega', palette: 'champagne', count: 3, label: '2027' },
  },
  {
    keywords: ['klcc', '雙子塔', '双子塔', '雙峰塔', '双峰塔'],
    effect: { kind: 'towerIgnite', intense: true, label: 'klcc' },
  },
  {
    keywords: ['炸', '爆', 'boom', '塌'],
    effect: { kind: 'towerBarrage', count: 2, label: 'boom' },
  },
  {
    // 'willow' is not a ShellType; 'kamuro' is the closest drooping-tail shell.
    keywords: ['發財', '发财', '暴富', '黃金', '黄金', 'huat', '發啊', '发啊'],
    effect: { kind: 'salvo', shell: 'kamuro', palette: 'champagne', count: 4, label: 'gold' },
  },
  {
    keywords: ['許願', '许愿', '葡萄', 'wish'],
    effect: { kind: 'salvo', shell: 'strobe', palette: 'platinum', count: 3, label: 'wish' },
  },
  {
    // 'auto' is not a PaletteId; 'ember' is used as the firework default.
    keywords: ['煙花', '烟花', 'firework'],
    effect: { kind: 'salvo', shell: 'crossette', palette: 'ember', count: 3, label: 'firework' },
  },
];

function normalize(text: string): string {
  return text.toLowerCase().replace(/\s+/g, ' ').trim();
}

/**
 * Returns the magic effect for the first matching keyword, or null when the text is ordinary.
 * Matching is case-insensitive and substring-based, so "happy  NEW year!" and "2027年快樂" both hit.
 */
export function matchDanmakuMagic(text: string): DanmakuMagicEffect | null {
  const haystack = normalize(text);
  if (haystack.length === 0) return null;
  for (const rule of RULES) {
    if (rule.keywords.some((kw) => haystack.includes(kw))) {
      return { ...rule.effect };
    }
  }
  return null;
}

export interface MagicCooldown {
  /** Returns true and starts a cooldown for `label` if it is not cooling down; false otherwise. */
  allow(label: string, now?: number): boolean;
  /** Clears all cooldowns. */
  reset(): void;
}

/**
 * Per-label cooldown so repeatedly typing the same keyword does not flood the sky.
 */
export function createMagicCooldown(cooldownMs = 1800): MagicCooldown {
  const lastFired = new Map<string, number>();
  return {
    allow(label, now = Date.now()) {
      const prev = lastFired.get(label);
      if (prev !== undefined && now - prev < cooldownMs) return false;
      lastFired.set(label, now);
      return true;
    },
    reset() {
      lastFired.clear();
    },
  };
}
