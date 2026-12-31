const common = /* glsl */ `
attribute vec3 aP0, aV0, aColA, aColB;
attribute vec4 aTime, aMisc;
uniform float uTime, uPx, uGain;
uniform vec2 uRes;
varying vec3 vCol; varying float vA;
float h11(float x){ return fract(sin(x * 12.9898) * 43758.5453); }
vec3 at(float t){
  float k = max(aTime.z, .02);
  vec3 vt = vec3(0., -aTime.w / k, 0.);
  vec3 p = aP0 + (aV0 - vt) * (1. - exp(-k * t)) / k + vt * t;
  // a negative strobe value is a spinner: its magnitude is the corkscrew radius
  if (aMisc.z < 0.) {
    vec3 axis = normalize(aV0 + vec3(.001));
    vec3 u = normalize(cross(axis, vec3(.31, .91, .27))), v = cross(axis, u);
    float q = t * (10. + aMisc.w * 6.) * (aMisc.w > .5 ? 1. : -1.) + aMisc.w * 40.;
    p += (u * cos(q) + v * sin(q)) * (-aMisc.z) * smoothstep(0., .35, t);
  }
  return p;
}
/** Colour temperature: white-hot for under 90ms, its own metal salt, then an ember dying to brown. */
vec3 temperature(float n, float age){
  vec3 c = mix(aColA, aColB, smoothstep(.2, .62, n));
  float lum = max(c.r, max(c.g, c.b));
  // #FF7A2A cooling to #5A1E0A
  vec3 ember = mix(vec3(1., .195, .023), vec3(.102, .013, .003) * 2.5, smoothstep(.82, 1., n));
  c = mix(c, ember * lum * .8, smoothstep(.62, .9, n) * .85);
  // dimmed shells (mega) get a proportionally dimmer birth flash
  float hot = clamp(max(aColA.r, max(aColA.g, aColA.b)) / 2.6, 0., 1.);
  // #FFF1D0
  return mix(c, vec3(2.8, 2.46, 1.76) * hot * hot, 1. - smoothstep(.04, .09, age));
}
/** Fade, flicker and the hard strobe of strobe shells. */
float brightness(float n){
  float fade = pow(1. - n, 1.35) * smoothstep(0., .02, n);
  float strobe = mix(1., step(.5, h11(floor(uTime * 18.) + aMisc.w * 78.233)), step(.6, aMisc.z) * step(.35, n));
  float twinkle = 1. + (h11(floor(uTime * 22.) * .37 + aMisc.w * 191.7) - .5) * mix(.35, 1.3, smoothstep(.45, .9, n));
  return fade * strobe * twinkle * uGain;
}`;

export const starVertex = /* glsl */ `${common}
varying float vSide, vS, vGlit, vSeed;
void main(){
  float s = position.x, age = uTime - aTime.x, n = age / aTime.y;
  if (aTime.y <= 0. || age < 0. || n >= 1.) { gl_Position = vec4(2., 2., 2., 1.); return; }
  float t = max(age - s * aMisc.y, 0.);
  vec4 a = projectionMatrix * viewMatrix * vec4(at(t), 1.), b = projectionMatrix * viewMatrix * vec4(at(t + .03), 1.);
  vec2 d = (b.xy / b.w - a.xy / a.w) * uRes; float l = length(d); d = l > 1e-4 ? d / l : vec2(0., 1.);
  vec2 nrm = vec2(-d.y, d.x);
  float w = aMisc.x * uPx * 1.5 * (1. - .7 * s);
  a.xy += nrm * position.y * w * 2. / uRes * a.w;
  gl_Position = a;
  vCol = mix(temperature(n, age), vec3(.95, .34, .07) * max(aColA.r, max(aColA.g, aColA.b)) * .5, s * .7);
  vA = brightness(n) * pow(1. - s, 1.6) * .8;
  vSide = position.y; vS = s; vSeed = aMisc.w;
  vGlit = smoothstep(.45, 1.0, aMisc.y);
}`;

export const starFragment = /* glsl */ `
uniform float uTime;
varying vec3 vCol; varying float vA, vSide, vS, vGlit, vSeed;
float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
void main(){
  float e = exp(-vSide * vSide * 5.) - .0067;
  // long willow and brocade tails break up into separate glittering embers
  float spark = step(.74, h21(vec2(floor(vS * 52. + vSeed * 91.), floor(uTime * 11. + vSeed * 37.))));
  float glit = mix(1., .22 + 2.6 * spark, vGlit * smoothstep(.04, .2, vS));
  gl_FragColor = vec4(vCol * e * vA * glit, 1.);
}`;

export const headVertex = /* glsl */ `${common}
varying vec2 vQ;
void main(){
  float age = uTime - aTime.x, n = age / aTime.y;
  if (aTime.y <= 0. || age < 0. || n >= 1.) { gl_Position = vec4(2., 2., 2., 1.); return; }
  vec4 c = projectionMatrix * viewMatrix * vec4(at(age), 1.);
  c.xy += position.xy * aMisc.x * uPx * 4.6 * 2. / uRes * c.w;
  gl_Position = c;
  vCol = temperature(n, age);
  vA = brightness(n);
  vQ = position.xy;
}`;

export const headFragment = /* glsl */ `
varying vec3 vCol; varying float vA; varying vec2 vQ;
void main(){
  float r2 = dot(vQ, vQ);
  if (r2 > 1.) discard;
  float core = exp(-r2 * 30.), halo = exp(-r2 * 5.) - .0067;
  float lum = max(vCol.r, max(vCol.g, vCol.b));
  vec3 c = mix(vCol, vec3(lum), .55) * core * .95 + vCol * halo * .09;
  gl_FragColor = vec4(c * vA, 1.);
}`;
