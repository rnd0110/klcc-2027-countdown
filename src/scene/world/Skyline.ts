import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { QualityTier, Vec3 } from '../../core/types';
import { mulberry32, range } from '../../core/rng';
import { disposeTree, type FrameContext, type SceneModule } from '../types';

/** Every tower is sunk to here so its base is always below the ground plane. */
const BASE = -3;
/** Nothing in the city bands may stand inside |x| < CORRIDOR: that frame belongs to KLCC. */
const CORRIDOR = 28;

export type LandmarkId = 'klTower' | 'merdeka118' | 'exchange106';
/** World positions of the landmarks; `launch` is where their fireworks leave from. */
export const LANDMARKS: Record<LandmarkId, { x: number; z: number; launch: Vec3 }> = {
  /** Observation pod. */
  klTower: { x: -88, z: -150, launch: [-88, 62, -150] },
  /** Tip of the spire; its crown sits at y 92. */
  merdeka118: { x: 112, z: -185, launch: [112, 122, -185] },
  /** Glowing crown. */
  exchange106: { x: 66, z: -168, launch: [66, 82, -168] },
};
export const LANDMARK_IDS = Object.keys(LANDMARKS) as LandmarkId[];
/** Distant metropolis roofs that fire in the barrage, three on each side. */
export const ROOFTOPS: Vec3[] = [[-128, 40, -172], [-106, 34, -132], [-52, 46, -160], [44, 42, -145], [88, 36, -126], [130, 44, -168]];

/** Invisible, generous tap targets over the three landmarks. */
export function landmarkProxies(): THREE.Mesh[] {
  const hidden = new THREE.MeshBasicMaterial({ visible: false });
  const shape: Record<LandmarkId, [radius: number, height: number]> = { klTower: [8, 84], merdeka118: [10, 124], exchange106: [10, 86] };
  return LANDMARK_IDS.map((id) => {
    const [radius, height] = shape[id];
    const m = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, height, 8), hidden);
    m.position.set(LANDMARKS[id].x, height / 2, LANDMARKS[id].z);
    m.userData = { id };
    m.updateMatrixWorld();
    return m;
  });
}

/** near / mid / far depth bands: [count, zNear, zFar, hMin, hMax] */
const BANDS: [number, number, number, number, number][] = [
  [70, -80, -125, 5, 20],
  [110, -128, -215, 9, 36],
  [110, -220, -316, 10, 40],
];

const buildingVertex = /* glsl */ `
attribute float aSeed;
varying vec3 vP, vN; varying float vSeed;
void main(){ vP = position; vN = normal; vSeed = aSeed; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`;

const buildingFragment = /* glsl */ `
varying vec3 vP, vN; varying float vSeed;
float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
void main(){
  bool sideX = abs(vN.x) > abs(vN.z);
  vec3 c = vec3(.0036, .0050, .0092) * (sideX ? .7 : 1.) + vec3(.022, .013, .005) * exp(-max(vP.y, 0.) / 9.);
  if (abs(vN.y) < .6) {
    vec2 cell = vec2((sideX ? vP.z : vP.x) / .95, vP.y / 1.2);
    vec2 id = floor(cell), f = fract(cell);
    float office = h21(vec2(id.y, vSeed * 31.7));
    float lit = step(.66 - .34 * step(.84, office), h21(id + vSeed * 17.3));
    float pane = step(.18, f.x) * step(f.x, .8) * step(.24, f.y) * step(f.y, .72);
    // once a pane is smaller than a pixel, fade to its average so it does not shimmer
    float far = clamp(fwidth(cell.y) * 1.6 - .5, 0., 1.);
    // far towers have gone to bed: two in five of their windows are dark
    float away = smoothstep(190., 330., distance(cameraPosition, vP));
    lit *= step(.4 * away, h21(id.yx * 2.3 + vSeed * 9.));
    float glow = mix(pane * lit, .11 * (1. - .4 * away), far);
    // each building leans warm gold, amber or white
    float house = h21(vec2(vSeed * 57.1, 3.));
    float tone = h21(id * 1.7 + vSeed);
    vec3 warm = house < .45 ? vec3(1., .66, .30) : house < .72 ? vec3(1., .50, .16) : vec3(1., .88, .70);
    vec3 tint = tone < .86 ? warm : vec3(.62, .76, 1.);
    c += tint * glow * mix(.28, 1.1, h21(id.yx + vSeed * 5.)) * step(0., vP.y);
    // a lit cornice on some of them breaks up the silhouettes
    c += warm * .018 * step(.8, h21(vec2(vSeed * 13., 9.)));
  }
  // depth haze: distance, thicker near the ground
  float d = distance(cameraPosition, vP);
  float haze = smoothstep(180., 640., d) * .66 + exp(-max(vP.y, 0.) / 8.) * .28;
  c = mix(c, vec3(.058, .038, .021), clamp(haze, 0., .85));
  // aerial perspective: the distant rows sit about 40% dimmer
  c *= 1. - .4 * smoothstep(200., 380., d);
  gl_FragColor = vec4(c, 1.);
}`;

/** Additive vertical band: the city's sodium glow and low mist. */
function band(z: number, height: number, colour: THREE.Color, falloff: number): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(1700, height);
  geo.translate(0, height / 2 + BASE, 0);
  const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uC: { value: colour }, uF: { value: falloff }, uTop: { value: height + BASE } },
    vertexShader: `varying vec3 vP;void main(){vP=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.);}`,
    fragmentShader: `uniform vec3 uC;uniform float uF,uTop;varying vec3 vP;void main(){float y=max(vP.y,0.);float n=.82+.18*sin(vP.x*.021+sin(vP.x*.007)*3.)*sin(vP.x*.047+1.3);float a=exp(-y/uF)*(1.-smoothstep(uTop*.6,uTop,vP.y))*n*(1.-smoothstep(500.,850.,abs(vP.x)));gl_FragColor=vec4(uC*a,1.);}`,
  }));
  mesh.position.z = z;
  return mesh;
}

function points(positions: number[], colour: THREE.Color, size: number): THREE.Points {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  return new THREE.Points(geo, new THREE.PointsMaterial({ color: colour, size, sizeAttenuation: false }));
}

/** The KL skyline: one merged mesh with shaded window grids, rooted below the ground. */
export class Skyline implements SceneModule {
  readonly root = new THREE.Group();
  private beacons: THREE.Points[] = [];

  constructor() {
    const r = mulberry32(118);
    const parts: THREE.BufferGeometry[] = [];
    let seed = 0;
    const add = (g: THREE.BufferGeometry, x: number, y: number, z: number) => {
      g.translate(x, y, z);
      const flat = g.index ? g.toNonIndexed() : g;
      seed = (seed + 0.618034) % 1;
      flat.setAttribute('aSeed', new THREE.Float32BufferAttribute(new Float32Array(flat.attributes.position!.count).fill(seed), 1));
      parts.push(flat);
    };
    const block = (w: number, h: number, d: number, x: number, z: number) => add(new THREE.BoxGeometry(w, h - BASE, d), x, (h + BASE) / 2, z);
    const column = (top: number, bottom: number, sides: number, y0: number, y1: number, x: number, z: number) =>
      add(new THREE.CylinderGeometry(top, bottom, y1 - y0, sides), x, (y0 + y1) / 2, z);

    const red: number[][] = [[], []];
    let n = 0;
    for (const [count, near, far, lo, hi] of BANDS) {
      for (let i = 0; i < count; i++) {
        const side = i % 2 ? 1 : -1;
        const w = range(r, 4, 12);
        // denser towards the middle of the frame, thinning out to the edges
        const x = side * (CORRIDOR + w / 2 + Math.pow(r(), 1.35) * (300 - CORRIDOR - w));
        const z = range(r, far, near);
        const d = range(r, 4, 10);
        const h = lo + Math.pow(r(), 1.7) * (hi - lo);
        block(w, h, d, x, z);
        let top = h;
        // stepped high-rises
        if (h > (lo + hi) * 0.42) {
          top += range(r, 2, 6);
          block(w * 0.66, top, d * 0.7, x, z - 0.6);
          if (r() < 0.4) {
            top += range(r, 1.5, 4);
            block(w * 0.34, top, d * 0.4, x, z - 1);
          }
          if (r() < 0.6) red[n++ % 2]!.push(x, top + 0.6, z);
        }
      }
    }
    // a low far layer closes the horizon, including directly behind KLCC
    for (let i = 0; i < 180; i++) {
      const w = range(r, 5, 16);
      block(w, range(r, 3, 15), range(r, 4, 9), range(r, -460, 460), range(r, -420, -325));
    }

    for (const [x, y, z] of ROOFTOPS) block(9, y, 8, x, z);

    const lit: THREE.BufferGeometry[] = [];
    const glow = (g: THREE.BufferGeometry, x: number, y: number, z: number) => {
      g.translate(x, y, z);
      lit.push(g.index ? g.toNonIndexed() : g);
    };
    // KL Tower: shaft, flared pod with two lit decks, antenna
    const kl = LANDMARKS.klTower;
    column(1.3, 3.2, 12, BASE, 55, kl.x, kl.z);
    column(6.6, 2.4, 20, 54, 60, kl.x, kl.z);
    column(4, 6.6, 20, 60, 65, kl.x, kl.z);
    column(0.2, 0.9, 8, 65, 80, kl.x, kl.z);
    for (const [y, rad] of [[60.2, 6.75], [62.2, 5.7], [56.4, 4.2]] as const) glow(new THREE.CylinderGeometry(rad, rad, 0.5, 28, 1, true), kl.x, y, kl.z);
    // Merdeka 118: faceted shaft, crown, needle spire
    const md = LANDMARKS.merdeka118;
    column(5.4, 10, 6, BASE, 70, md.x, md.z);
    column(2.6, 5.4, 5, 70, 98, md.x, md.z);
    add(new THREE.ConeGeometry(2.6, 9, 5), md.x, 102.5, md.z);
    column(0.12, 0.6, 6, 106, 122, md.x, md.z);
    for (const y of [70, 84, 92, 98]) glow(new THREE.CylinderGeometry(y === 70 ? 5.55 : (98 - y) * 0.1 + 2.75, y === 70 ? 5.55 : (98 - y) * 0.1 + 2.75, 0.45, 6, 1, true), md.x, y, md.z);
    glow(new THREE.ConeGeometry(1.5, 8, 5, 1, true), md.x, 103, md.z);
    for (let i = 0; i < 6; i++) {
      // the facet edges are drawn in light
      const a = (i / 6) * Math.PI * 2;
      const from = new THREE.Vector3(Math.sin(a) * 10.05, BASE, Math.cos(a) * 10.05);
      const to = new THREE.Vector3(Math.sin(a) * 5.45, 70, Math.cos(a) * 5.45);
      const g = new THREE.CylinderGeometry(0.13, 0.13, from.distanceTo(to), 4);
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize()));
      const mid = from.lerp(to, 0.5);
      glow(g, md.x + mid.x, mid.y, md.z + mid.z);
    }
    // Exchange 106: square shaft with a glowing crown
    const ex = LANDMARKS.exchange106;
    block(12, 72, 12, ex.x, ex.z);
    add(new THREE.CylinderGeometry(5.4, 8.4, 10, 4).rotateY(Math.PI / 4), ex.x, 77, ex.z);
    for (const y of [72.3, 75.5, 78.7, 81.8]) {
      const rad = 8.55 - (y - 72) * 0.3;
      glow(new THREE.CylinderGeometry(rad, rad, 0.55, 4, 1, true).rotateY(Math.PI / 4), ex.x, y, ex.z);
    }

    // a lit helipad crown marks each launch roof
    for (const [x, y, z] of ROOFTOPS) glow(new THREE.CylinderGeometry(3.2, 3.2, 0.4, 4, 1, true).rotateY(Math.PI / 4), x, y + 0.3, z);

    const merged = mergeGeometries(parts);
    this.root.add(new THREE.Mesh(merged, new THREE.ShaderMaterial({ vertexShader: buildingVertex, fragmentShader: buildingFragment })));
    parts.forEach((p) => p.dispose());
    const lights = mergeGeometries(lit);
    this.root.add(new THREE.Mesh(lights, new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.12, 0.55), fog: false, side: THREE.DoubleSide })));
    lit.forEach((p) => p.dispose());

    const masts = points([...LANDMARK_IDS.flatMap((id) => [LANDMARKS[id].x, LANDMARKS[id].launch[1] + 0.8, LANDMARKS[id].z]), kl.x, 80.8, kl.z], new THREE.Color(2.6, 0.2, 0.12), 3.5);
    this.beacons = red.map((p) => points(p, new THREE.Color(1.9, 0.14, 0.08), 2));
    this.root.add(masts, ...this.beacons,
      band(-445, 76, new THREE.Color(0.135, 0.076, 0.028), 15),
      band(-322, 46, new THREE.Color(0.052, 0.033, 0.018), 12),
      band(-218, 30, new THREE.Color(0.036, 0.024, 0.015), 9),
      band(-108, 17, new THREE.Color(0.018, 0.014, 0.012), 6),
    );
  }

  update(ctx: FrameContext): void {
    this.beacons.forEach((b, i) => { b.visible = ctx.reducedMotion || (ctx.time + i * 1.1) % 2.2 < 1.5; });
  }
  setQuality(_t: QualityTier): void {}
  dispose(): void { disposeTree(this.root); }
}
