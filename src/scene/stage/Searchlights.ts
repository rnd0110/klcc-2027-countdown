import * as THREE from 'three';
import type { QualityTier } from '../../core/types';
import type { FrameContext } from '../types';
import { BEAM_GLSL } from './beamShader';
import { HEADER_Y } from './layout';

const HOT: Record<QualityTier, number> = { high: 16, medium: 12, low: 8 };
const LENGTH = 170;
const CHAMPAGNE = new THREE.Color(0.93, 0.8, 0.46);
export const FESTIVAL = [
  new THREE.Color(1, 0.72, 0.28), // champagne gold
  new THREE.Color(0.16, 0.82, 1), // electric cyan
  new THREE.Color(1, 0.2, 0.55), // magenta rose
  new THREE.Color(1, 0.9, 0.74), // warm white
];

/** One cohesive pair per musical phrase: gold with cyan, or gold with magenta rose. */
export const PHRASE_PAIRS: readonly (readonly [THREE.Color, THREE.Color])[] = [[FESTIVAL[0]!, FESTIVAL[1]!], [FESTIVAL[0]!, FESTIVAL[2]!]];
export const PEAK_ALPHA = 0.22;

interface Base { pos: [number, number, number]; truss: boolean }
const mirror = (truss: boolean, list: [number, number, number][]): Base[][] =>
  list.map(([x, y, z]) => [{ pos: [-x, y, z], truss }, { pos: [x, y, z], truss }]);
/** Tall stadium beams from behind and beside the stage, and moving heads up on the truss. */
const STADIUM = mirror(false, [[28, 1, 34], [46, 1, 26], [36, 1, 40], [62, 1, 18]]);
const TRUSS = mirror(true, [[5, HEADER_Y + 3, 42.2], [21, HEADER_Y + 1.6, 42.2], [13, HEADER_Y + 3, 42.2], [27, 15, 44]]);
/** In the order they switch on: alternating truss and stadium pairs, each pair mirrored. */
const BASES: Base[] = TRUSS.flatMap((pair, i) => [...pair, ...STADIUM[i]!]);

/** Sky-piercing volumetric beams over the stage and the barges, plus their glow on the water. */
export class Searchlights {
  readonly root = new THREE.Group();
  private beams: { pivot: THREE.Group; mat: THREE.ShaderMaterial; level: number; side: number; pair: number; truss: boolean }[] = [];
  private pools: { mat: THREE.ShaderMaterial; pair: number }[] = [];
  private tier: QualityTier = 'high';
  private phase = 0;
  private bars = 0;
  overdrive = false;
  /** The two colours of the current phrase, shared with the rest of the rig and the crowd. */
  pair: readonly [THREE.Color, THREE.Color] = PHRASE_PAIRS[0]!;

  constructor() {
    const geo = new THREE.CylinderGeometry(7, 0.35, LENGTH, 24, 1, true);
    geo.translate(0, LENGTH / 2, 0);
    BASES.forEach((base, i) => {
      const mat = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
        uniforms: { uA: { value: 0 }, uC: { value: CHAMPAGNE.clone() }, uTime: { value: 0 }, uSeed: { value: i * 0.37 } },
        vertexShader: `varying float vL,vDist;varying vec3 vN,vV,vW;void main(){vL=position.y/${LENGTH}.;vW=(modelMatrix*vec4(position,1.)).xyz;vec4 mv=modelViewMatrix*vec4(position,1.);vN=normalMatrix*normal;vV=-mv.xyz;vDist=length(mv.xyz);gl_Position=projectionMatrix*mv;}`,
        fragmentShader: `uniform float uA,uSeed;uniform vec3 uC;varying float vL,vDist;varying vec3 vN,vV,vW;${BEAM_GLSL}
          void main(){float a=uA*(beam(vL,vN,vV,uSeed)+flare(vL)*4.);
          // softer where a beam crosses the towers
          a*=mix(.5,1.,max(smoothstep(12.,28.,abs(vW.x)),1.-smoothstep(8.,18.,vW.y)));
          a=dither(a*smoothstep(0.,14.,vDist));gl_FragColor=vec4(uC*a,1.);}`,
      });
      const cone = new THREE.Mesh(geo, mat);
      cone.layers.set(1);
      cone.frustumCulled = false;
      const pivot = new THREE.Group();
      pivot.position.set(...base.pos);
      if (base.truss) pivot.scale.set(0.55, 0.62, 0.55);
      pivot.add(cone);
      this.root.add(pivot);
      this.beams.push({ pivot, mat, level: 0, side: base.pos[0] < 0 ? -1 : 1, pair: i >> 1, truss: base.truss });
    });

    const pool = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    [[-30, 48], [30, 48], [-11, 53], [11, 53], [0, 58], [-52, 40], [52, 40]].forEach(([x, z], i) => {
      const mat = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        uniforms: { uA: { value: 0 }, uC: { value: CHAMPAGNE.clone() } },
        vertexShader: `varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
        fragmentShader: `uniform float uA;uniform vec3 uC;varying vec2 vUv;void main(){float d=length(vUv-.5)*2.;float a=uA*pow(max(1.-d,0.),1.8)*(.8+.2*sin(vUv.y*70.));gl_FragColor=vec4(uC*a,1.);}`,
      });
      const mesh = new THREE.Mesh(pool, mat);
      mesh.layers.set(1);
      mesh.position.set(x!, -0.2, z!);
      mesh.scale.set(24, 1, 16);
      this.root.add(mesh);
      this.pools.push({ mat, pair: i });
    });
  }

  update(ctx: FrameContext): void {
    const hot = ctx.phase === 'celebrating' || this.overdrive;
    const tense = !hot && ctx.phase === 'final10';
    const lit = hot ? HOT[this.tier] : tense ? 8 : 4;

    const still = ctx.reducedMotion;
    const amp = still ? 0 : hot ? 1 : tense ? 0.6 : 0.35;
    const bass = still ? 0 : ctx.bass;
    const mid = still ? 0 : ctx.mid;
    const period = hot ? 7 : tense ? 16 : 36;
    // the synths set how fast the rig sweeps
    if (!still) {
      this.phase += (ctx.dt / period) * Math.PI * 2 * (1 + 1.8 * mid * amp);
      this.bars += ctx.dt / 1.875;
    }
    // the choreography changes every eight bars: open fan, crossing blades, pair chase
    const look = hot && !still ? Math.floor(this.bars / 8) % 3 : 0;
    this.pair = PHRASE_PAIRS[Math.floor(this.bars / 8) % PHRASE_PAIRS.length]!;

    this.beams.forEach((b, i) => {
      const chase = look === 2 ? 0.25 + 0.75 * Math.max(0, Math.cos(this.bars * Math.PI * 4 - b.pair * 0.9)) ** 3 : 1;
      const base = (this.overdrive ? 0.19 : hot ? 0.16 : tense ? 0.12 : 0.1) * (b.truss ? 0.85 : 1);
      const pulse = hot ? 0.45 + 0.85 * bass + 0.45 * mid : 0.85 + amp * 0.6 * bass;
      const target = i < lit ? Math.min(PEAK_ALPHA, base * pulse * chase) : 0;
      // snap up with the kick, fall back gently
      b.level += (target - b.level) * Math.min(1, ctx.dt * (target > b.level ? 22 : 6));
      b.mat.uniforms.uA!.value = b.level;
      b.mat.uniforms.uTime!.value = still ? 0 : ctx.time % 3600;
      b.pivot.visible = b.level > 0.002;
      const colour = b.mat.uniforms.uC!.value as THREE.Color;
      colour.lerp(hot ? this.pair[b.pair % 2]! : CHAMPAGNE, Math.min(1, ctx.dt * 4));

      const wave = Math.sin(this.phase + b.pair * 0.8);
      if (b.truss) {
        // moving heads: wide crossing fans, then hard X sweeps, then a snapping chase
        const rank = b.pair >> 1;
        const lean = look === 1
          ? -0.55 + 0.75 * Math.sin(this.phase * 1.6 + rank * 0.35)
          : look === 2 && !still
            ? (Math.floor(this.bars * 4 + rank) % 2 ? 0.95 : -0.25)
            : 0.3 + 0.5 * Math.sin(this.phase * 1.3 + rank * 0.9) * (hot ? 1 : 0.5) + rank * 0.12;
        const goal = -b.side * (lean + 0.2 * bass * amp);
        b.pivot.rotation.z += (goal - b.pivot.rotation.z) * Math.min(1, ctx.dt * 12);
        b.pivot.rotation.x = -0.12 + 0.45 * Math.cos(this.phase * 1.1 + rank * 1.4) * (hot ? 1 : 0.35);
        return;
      }
      const lean = look === 1
        ? -0.25 + 0.65 * wave // blades cross over the centre
        : 0.36 + 0.42 * wave;
      // the kick throws the fan wider
      b.pivot.rotation.z = -b.side * (lean + 0.22 * bass * amp);
      b.pivot.rotation.x = -0.2 + 0.34 * Math.cos(this.phase * 0.8 + b.pair) - 0.1 * mid * amp;
    });
    for (const p of this.pools) {
      const u = p.mat.uniforms;
      u.uA!.value = (hot ? 0.07 + 0.2 * bass : tense ? 0.05 + 0.08 * bass : 0.04) * (this.tier === 'low' ? 0.6 : 1);
      (u.uC!.value as THREE.Color).lerp(hot ? this.pair[p.pair % 2]! : CHAMPAGNE, Math.min(1, ctx.dt * 4));
    }
  }
  setQuality(t: QualityTier): void { this.tier = t; }
}
