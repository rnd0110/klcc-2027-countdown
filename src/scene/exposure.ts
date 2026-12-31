/** Dips the tone-mapping exposure under heavy bursts so towers and type never clip to white. */
export const DUCK = { attack: 0.08, release: 0.6, max: 0.22, big: 0.1, small: 0.04 };

export function createExposureDuck() {
  let energy = 0;
  let dip = 0;
  return {
    hit(big: boolean): void { energy = Math.min(DUCK.max, energy + (big ? DUCK.big : DUCK.small)); },
    /** Returns the exposure for this frame (1 when the sky is quiet). */
    step(dt: number): number {
      energy *= Math.exp(-dt / DUCK.release);
      const tau = energy > dip ? DUCK.attack : DUCK.release;
      dip += (energy - dip) * (1 - Math.exp(-dt / tau));
      return 1 - dip;
    },
    get dip(): number { return dip; },
  };
}
