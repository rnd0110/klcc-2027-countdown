/** Mainstage dimensions in world units, shared by the geometry, the video layer and the tests. */
export const DECK = { width: 46, depth: 10, z: 45, top: 0.7 };
/** The 16:9 video is as tall as the centre wall, so its bottom edge clears the raised arms. */
export const SCREEN = { w: 24, h: 10.5, y: 11.2, z: 41 };
/** Underside of the main portal header, above the centre wall. */
export const HEADER_Y = 16.8;
export const PORTAL_HALF = 23;
export const INNER_TOWER_X = 13.4;
/** Angled IMAG screens either side; `yaw` turns each face in towards the middle. */
export const WING = { x: 21, y: 10, z: 45, w: 13, h: 8.5, yaw: (18 * Math.PI) / 180 };
export const FASCIA = { w: 34, h: 1.6, y: HEADER_Y + 2.25, z: 42.65 };

/** Eight front-lip Sparkular nozzles, then the two high truss shooters. */
export const SPARK_EMITTERS: readonly (readonly [number, number, number])[] = [
  ...[-18, -12, -6, -2, 2, 6, 12, 18].map((x) => [x, 1.1, 49.5] as const),
  [-18.5, FASCIA.y - 0.6, 43.3], [18.5, FASCIA.y - 0.6, 43.3],
];
export const LIP_EMITTERS = 8;
