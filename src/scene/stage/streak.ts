/**
 * Turns a unit quad (x 0..1 along, y -1..1 across) into a screen-facing streak between two world
 * points, `px` wide at a 900px-high viewport.
 */
export const STREAK_GLSL = /* glsl */ `
vec4 streak(vec3 from, vec3 to, float px){
  vec4 a = projectionMatrix * viewMatrix * vec4(from, 1.), b = projectionMatrix * viewMatrix * vec4(to, 1.);
  if (a.w < 1. || b.w < 1.) return vec4(2., 2., 2., 1.);
  vec2 aspect = vec2(projectionMatrix[1][1] / projectionMatrix[0][0], 1.);
  vec2 d = (b.xy / b.w - a.xy / a.w) * aspect;
  float l = length(d);
  d = l > 1e-5 ? d / l : vec2(0., 1.);
  vec4 p = mix(a, b, position.x);
  p.xy += vec2(-d.y, d.x) / aspect * position.y * px / 900. * p.w;
  return p;
}`;
