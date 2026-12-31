/**
 * Photographic light beam: Gaussian across, inverse-square along, drifting haze noise and dither.
 * Needs `vL` (0 at the fixture, 1 at the far end), `vN`, `vV` and a `uTime` uniform.
 */
export const BEAM_GLSL = /* glsl */ `
uniform float uTime;
float bh(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float bn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(bh(i), bh(i + vec2(1,0)), f.x), mix(bh(i + vec2(0,1)), bh(i + vec2(1,1)), f.x), f.y); }
float beam(float l, vec3 n, vec3 v, float seed){
  float e = abs(dot(normalize(n), normalize(v)));
  // r is the offset from the beam's axis: 1 on the silhouette, where the light is exactly zero
  float r2 = 1. - e * e;
  float across = max(0., exp(-6. * r2) - .00248);
  float d = l / .25;
  float along = (1. / (1. + d * d)) * (1. - smoothstep(.65, 1., l));
  float haze = .6 + .4 * bn(vec2(l * 11. - uTime * .35 + seed, e * 3. + uTime * .12 + seed * 7.));
  return across * along * haze;
}
/** The hot source at the fixture head: the first 2% of the beam. */
float flare(float l){ return 1. - smoothstep(0., .02, l); }
float dither(float a){ return max(0., a + (bh(gl_FragCoord.xy + fract(uTime)) - .5) / 255. * step(.002, a)); }
`;
