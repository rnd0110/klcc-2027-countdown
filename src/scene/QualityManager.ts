import type { QualityTier } from '../core/types';

export const TIER: Record<QualityTier, { ratio: number; samples: number }> = {
  high: { ratio: 2, samples: 4 }, medium: { ratio: 1.5, samples: 2 }, low: { ratio: 1, samples: 0 },
};

export function initialTier(): { tier: QualityTier; forced: boolean } {
  const q = new URLSearchParams(location.search).get('q');
  if (q === 'high' || q === 'medium' || q === 'low') return { tier: q, forced: true };
  return { tier: matchMedia('(pointer: coarse)').matches ? 'medium' : 'high', forced: false };
}

/** Steps down (never up) when the median frame over 2s exceeds 20ms. */
export class QualityManager {
  tier: QualityTier;
  private samples: number[] = [];
  private span = 0;
  private forced: boolean;

  constructor(private onChange: (t: QualityTier) => void) {
    const init = initialTier();
    this.tier = init.tier;
    this.forced = init.forced;
  }

  /** `msToZero` locks changes from T−15s to T+6s. */
  frame(ms: number, msToZero: number): void {
    if (this.forced || document.hidden || ms > 250 || (msToZero < 15_000 && msToZero > -6000)) {
      this.samples.length = 0;
      this.span = 0;
      return;
    }
    this.samples.push(ms);
    this.span += ms;
    if (this.span < 2000) return;
    const median = [...this.samples].sort((a, b) => a - b)[this.samples.length >> 1]!;
    this.samples.length = 0;
    this.span = 0;
    if (median <= 20 || this.tier === 'low') return;
    this.tier = this.tier === 'high' ? 'medium' : 'low';
    this.onChange(this.tier);
  }
}
