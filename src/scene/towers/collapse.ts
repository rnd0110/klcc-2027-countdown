/** Pure functions of seconds since the collapse began, so it replays identically. */
export const THETA_MAX = 1.25;
export const RUBBLE_AT = 5.2;
export const BRIDGE_Y = 34;
export const STRUT_DELAY = 0.1;
export const SILENCE = 0.12;

export const theta = (t: number): number => (t <= 0.7 ? 0 : Math.min(THETA_MAX, 0.01 * Math.cosh(1.12 * (t - 0.7))));
export const thetaRate = (t: number): number => {
  if (t <= 0.7 || theta(t) >= THETA_MAX) return 0;
  return 0.0112 * Math.sinh(1.12 * (t - 0.7));
};
export const sink = (t: number): number => (t <= 1.6 ? 0 : -1.1 * Math.pow(t - 1.6, 2.2));
export const bridgeY = (t: number): number => Math.max(0.4, BRIDGE_Y - 4.5 * Math.max(0, t) ** 2);
export const bridgeRoll = (t: number): number => 1.1 * Math.min(Math.max(0, t), bridgeLanding());
export const bridgeLanding = (): number => Math.sqrt((BRIDGE_Y - 0.4) / 4.5);

/** Trauma .5 at 0, floor .3 from 1.6, 1.0 at 5.2; decays 1.1 per second. */
export function trauma(t: number): number {
  if (t < 0) return 0;
  if (t >= RUBBLE_AT) return Math.max(0, 1 - 1.1 * (t - RUBBLE_AT));
  const kick = Math.max(0, 0.5 - 1.1 * t);
  return t >= 1.6 ? Math.max(0.3, kick) : kick;
}
export const REBUILD_SECONDS = 4.2;
