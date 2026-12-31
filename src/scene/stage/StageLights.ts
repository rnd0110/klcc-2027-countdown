import * as THREE from 'three';
import type { QualityTier } from '../../core/types';
import type { FrameContext } from '../types';
import { FESTIVAL, PHRASE_PAIRS } from './Searchlights';
import { BEAM_GLSL } from './beamShader';
import { FASCIA, HEADER_Y, INNER_TOWER_X, PORTAL_HALF, WING } from './layout';

const GOLD = new THREE.Color(0.93, 0.74, 0.38);
const ICE = new THREE.Color(0.55, 0.82, 1);
const PALETTE = FESTIVAL;

type Kind = 'head' | 'side' | 'lip' | 'back' | 'blinder';
interface Fixture { kind: Kind; pos: THREE.Vector3; side: number; i: number }

/** `head` and `back` counts are per tier; fixtures are sorted so a lower tier stays symmetric. */
const PICK: Record<QualityTier, Record<Kind, number>> = {
  high: { head: 12, side: 4, lip: 10, back: 6, blinder: 26 },
  medium: { head: 8, side: 4, lip: 8, back: 4, blinder: 18 },
  low: { head: 4, side: 2, lip: 4, back: 2, blinder: 10 },
};

function fixtures(): Fixture[] {
  const out: Fixture[] = [];
  const add = (kind: Kind, xs: number[], y: number, z: number) =>
    // outermost pairs first
    [...xs].sort((a, b) => Math.abs(b) - Math.abs(a) || a - b)
      .forEach((x, i) => out.push({ kind, pos: new THREE.Vector3(x, y, z), side: x < 0 ? -1 : 1, i }));
  add('head', [-20.5, -17, -13.5, -10, -6.5, -2.5, 2.5, 6.5, 10, 13.5, 17, 20.5], HEADER_Y - 0.1, 42.8);
  add('side', [-PORTAL_HALF - 0.9, PORTAL_HALF + 0.9], 14, 42.8);
  add('side', [-PORTAL_HALF - 0.9, PORTAL_HALF + 0.9], 7, 42.8);
  add('lip', [-21, -15, -9.5, -5.6, -3.8, 3.8, 5.6, 9.5, 15, 21], 0.85, 49.6);
  add('back', [-11, -5.4, -2.6, 2.6, 5.4, 11], 1.15, 43.2);
  // blinders along the top of the fascia, then three on each wing tower
  add('blinder', Array.from({ length: 10 }, (_, i) => -16.2 + i * 3.6), FASCIA.y + FASCIA.h / 2 + 0.35, 42.9);
  for (const side of [-1, 1]) {
    [-4.6, 0, 4.6].forEach((lx, k) => out.push({
      kind: 'blinder', side, i: 10 + k * 2 + (side > 0 ? 1 : 0),
      pos: new THREE.Vector3(side * WING.x + lx * Math.cos(WING.yaw), WING.y + WING.h / 2 + 1.25, WING.z + lx * side * Math.sin(WING.yaw)),
    }));
  }
  return out;
}

/**
 * Festival rig: moving heads, deck uplights, audience blinders and truss chase strips.
 * One instanced draw for every beam, one for the lamps, one for the strips.
 */
export class StageLights {
  readonly root = new THREE.Group();
  private all = fixtures();
  private active: Fixture[] = [];
  private beams: THREE.InstancedMesh;
  private lamps: THREE.InstancedMesh;
  private glow: THREE.InstancedMesh;
  private strips: THREE.InstancedMesh;
  private stripData: { run: number; along: number }[] = [];
  private beamA: THREE.InstancedBufferAttribute;
  private glowA: THREE.InstancedBufferAttribute;
  private level = 0.4;
  private hotMix = 0;
  private tenseMix = 0;
  private sweep = 0;
  private blind = 0;
  private sinceBlind = 9;
  private lastBeat = 0;
  private punched = false;
  private chaseAt = 0;
  private d = new THREE.Object3D();
  private colour = new THREE.Color();
  overdrive = false;
  pair: readonly [THREE.Color, THREE.Color] = PHRASE_PAIRS[0]!;
  private beamTime = { value: 0 };

  constructor() {
    const n = this.all.length;
    // unit cone pointing along +y, scaled per instance to (radius, length, radius)
    const cone = new THREE.CylinderGeometry(1, 0.09, 1, 20, 1, true);
    cone.translate(0, 0.5, 0);
    this.beamA = new THREE.InstancedBufferAttribute(new Float32Array(n), 1).setUsage(THREE.DynamicDrawUsage);
    cone.setAttribute('aA', this.beamA);
    this.beams = new THREE.InstancedMesh(cone, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      vertexShader: `attribute float aA;varying float vL,vA,vDist;varying vec3 vN,vV,vC;void main(){vL=position.y;vA=aA;vC=instanceColor;
        mat3 m=mat3(instanceMatrix);vec3 s=vec3(dot(m[0],m[0]),dot(m[1],m[1]),dot(m[2],m[2]));
        vec4 mv=modelViewMatrix*instanceMatrix*vec4(position,1.);vN=normalMatrix*(m*(normal/s));vV=-mv.xyz;vDist=length(mv.xyz);gl_Position=projectionMatrix*mv;}`,
      uniforms: { uTime: this.beamTime },
      fragmentShader: `varying float vL,vA,vDist;varying vec3 vN,vV,vC;${BEAM_GLSL}
        void main(){float a=vA*(beam(vL,vN,vV,vC.r*3.)*1.7+flare(vL)*3.);a=dither(a*smoothstep(2.,16.,vDist));gl_FragColor=vec4(vC*a,1.);}`,
    }), n);

    this.lamps = new THREE.InstancedMesh(new THREE.SphereGeometry(0.24, 10, 8), new THREE.MeshBasicMaterial(), n);

    const quad = new THREE.PlaneGeometry(1, 1);
    this.glowA = new THREE.InstancedBufferAttribute(new Float32Array(n), 1).setUsage(THREE.DynamicDrawUsage);
    quad.setAttribute('aA', this.glowA);
    this.glow = new THREE.InstancedMesh(quad, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `attribute float aA;varying float vA;varying vec2 vUv;varying vec3 vC;void main(){vA=aA;vUv=uv;vC=instanceColor;gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);}`,
      fragmentShader: `varying float vA;varying vec2 vUv;varying vec3 vC;void main(){float d=length(vUv-.5)*2.;float a=vA*pow(max(1.-d,0.),2.2);gl_FragColor=vec4(vC*a,1.);}`,
    }), n);

    const places: THREE.Matrix4[] = [];
    const seg = (x: number, y: number, w: number, h: number, run: number, along: number) => {
      this.d.position.set(x, y, 43.2);
      this.d.quaternion.identity();
      this.d.scale.set(w, h, 0.07);
      this.d.updateMatrix();
      places.push(this.d.matrix.clone());
      this.stripData.push({ run, along });
    };
    [-PORTAL_HALF - 0.55, -INNER_TOWER_X - 0.55, INNER_TOWER_X + 0.55, PORTAL_HALF + 0.55].forEach((x, run) => {
      for (let i = 0; i < 16; i++) seg(x, 1.2 + i * 1.08, 0.09, 0.6, run, i);
    });
    for (const [run, y] of [[4, HEADER_Y], [5, HEADER_Y + 1.4]] as const) {
      for (let i = 0; i < 48; i++) seg(-PORTAL_HALF + (i + 0.5) * ((PORTAL_HALF * 2) / 48), y, 0.62, 0.09, run, i);
    }
    this.strips = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial(), places.length);
    places.forEach((m, i) => {
      this.strips.setMatrixAt(i, m);
      this.strips.setColorAt(i, GOLD);
    });

    for (const m of [this.beams, this.lamps, this.glow]) {
      for (let i = 0; i < n; i++) m.setColorAt(i, GOLD);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    }
    for (const m of [this.beams, this.lamps, this.glow, this.strips]) {
      m.frustumCulled = false;
      m.layers.set(1);
      this.root.add(m);
    }
    this.setQuality('high');
  }

  punch(): void { this.punched = true; }
  /** The strobe envelope, shared with the LED screens. */
  get flash(): number { return this.blind; }

  setQuality(t: QualityTier): void {
    this.active = this.all.filter((f) => f.i < PICK[t][f.kind]);
    this.beams.count = this.lamps.count = this.glow.count = this.active.length;
  }

  update(ctx: FrameContext): void {
    const hot = ctx.phase === 'celebrating' || this.overdrive;
    const tense = !hot && ctx.phase === 'final10';
    const k = Math.min(1, ctx.dt * 2);
    this.hotMix += ((hot ? 1 : 0) - this.hotMix) * k;
    this.tenseMix += ((tense ? 1 : 0) - this.tenseMix) * k;
    this.level += ((hot ? 1 : tense ? 0.8 : 0.5) - this.level) * k;
    const still = ctx.reducedMotion;
    // how hard the rig answers the music: politely before midnight, fully after
    const amp = still ? 0 : hot ? 1 : tense ? 0.65 : 0.35;
    const bass = still ? 0 : ctx.bass;
    const mid = still ? 0 : ctx.mid;
    const high = still ? 0 : ctx.high;
    if (!still) this.sweep += (ctx.dt / (hot ? 6 : tense ? 14 : 18)) * Math.PI * 2 * (1 + 2 * mid * amp);

    // blinders punch on a rising kick or boom, held under 3 flashes a second (photosensitivity)
    this.sinceBlind += ctx.dt;
    const kick = bass > 0.62 && this.lastBeat <= 0.62;
    if (!still && hot && (kick || this.punched) && this.sinceBlind > 0.42) {
      this.blind = 1;
      this.sinceBlind = 0;
    }
    this.lastBeat = bass;
    this.punched = false;
    this.blind = Math.max(0, this.blind - ctx.dt * 3.2);

    const hm = this.hotMix;
    const tm = this.tenseMix;
    const d = this.d;
    const up = new THREE.Vector3(0, 1, 0);
    const dir = new THREE.Vector3();
    const place = (mesh: THREE.InstancedMesh, i: number, pos: THREE.Vector3) => {
      d.position.copy(pos);
      d.updateMatrix();
      mesh.setMatrixAt(i, d.matrix);
    };
    const flare = 1 + amp * (0.9 * bass);
    this.beamTime.value = still ? 0 : ctx.time % 3600;
    const pair = this.pair;

    this.active.forEach((f, n) => {
      const wave = Math.sin(this.sweep + f.i * 0.9);
      const wave2 = Math.cos(this.sweep * 0.73 + f.i * 1.7);
      // calm shows stay gold and ice; the festival uses the whole palette and rotates it
      const c = this.colour.copy(f.i % 2 ? ICE : GOLD);
      if (hm > 0.01) c.lerp(pair[f.i % 2]!, hm);
      if (tm > 0.01) c.lerp(ICE, tm * 0.8);
      let len = 0;
      let radius = 0;
      let alpha = 0;
      let glow = 0;
      let glowSize = 1;
      let lamp = f.kind === 'lip' || f.kind === 'back' ? 0.7 : 1;
      switch (f.kind) {
        case 'head':
        case 'side': {
          const outer = f.kind === 'side';
          const down = !outer && f.i % 4 >= 2;
          // calm: fan up and out; tense: converge on centre stage; hot: wide crossing sweeps
          dir.set(f.side * (outer ? 0.75 : 0.35) + wave * (0.25 + 0.4 * hm) + f.side * 0.4 * bass * amp, outer ? 0.55 + 0.3 * wave2 : 0.8 + 0.2 * wave2, 0.25 + 0.3 * wave2 + 0.25 * mid * amp);
          // every other head throws down across the performers
          if (down) dir.set(wave * 0.45, -1, 0.55 + 0.2 * wave2);
          if (tm > 0.01) dir.lerp(new THREE.Vector3(-f.pos.x, 2.5 - f.pos.y, 6).normalize(), tm);
          len = down ? 15 : 34 + 30 * hm;
          radius = (down ? 1.3 : 2.4) * (1 - 0.5 * tm) * (1 + 0.3 * bass * amp);
          alpha = (down ? 0.13 : 0.2) * this.level * (0.55 + amp * (0.7 * bass + 0.55 * mid)) * (amp < 0.5 ? 1.25 : 1);
          glow = (0.9 * this.level + 0.5 * bass * hm) * flare;
          glowSize = 1.9 + 0.8 * bass * amp;
          break;
        }
        case 'lip':
          dir.set(f.side * 0.12 + wave * 0.18 * (1 - tm) + f.side * 0.2 * bass * amp, 1, -0.1);
          len = 4.5 + 3 * hm + 2 * bass * amp;
          radius = 0.9;
          alpha = 0.06 * this.level + 0.09 * bass * hm + 0.05 * this.blind;
          glow = 0.25 * this.level + 1.5 * this.blind;
          glowSize = 1.2 + 2.6 * this.blind;
          break;
        case 'back':
          dir.set(wave * 0.2, 1, 0.12);
          len = 4.2 + 2 * mid * amp;
          radius = 1.6 * (1 - 0.35 * tm);
          alpha = 0.22 * this.level + 0.2 * mid * amp;
          glow = 0.55 * this.level + 1.4 * this.blind;
          glowSize = 2 + 2 * this.blind;
          break;
        case 'blinder':
          // audience blinders: no beam, a warm wall of light on the kick
          dir.set(0, 1, 0);
          c.copy(PALETTE[3]!);
          glow = 0.14 * this.level + (f.i % 2 ? 1 : 0.8) * 2.8 * this.blind;
          glowSize = 1.5 + 5.6 * this.blind;
          lamp = 0.8;
          break;
      }
      d.quaternion.setFromUnitVectors(up, dir.normalize());
      d.scale.set(radius, len, radius);
      place(this.beams, n, f.pos);
      this.beamA.setX(n, Math.min(0.22, alpha));
      this.beams.setColorAt(n, c);

      d.quaternion.identity();
      d.scale.setScalar(lamp);
      place(this.lamps, n, f.pos);
      d.scale.setScalar(glowSize);
      place(this.glow, n, f.pos);
      this.glowA.setX(n, glow);
      this.glow.setColorAt(n, this.blind > 0.2 && (f.kind === 'lip' || f.kind === 'back') ? GOLD : c);
      // above 1.0 so the lens blooms
      this.lamps.setColorAt(n, c.multiplyScalar(f.kind === 'blinder' ? 0.3 + 1.9 * this.blind : 1 + this.level * 0.9 + amp * bass));
    });
    for (const m of [this.beams, this.lamps, this.glow]) {
      m.instanceMatrix.needsUpdate = true;
      m.instanceColor!.needsUpdate = true;
    }
    this.beamA.needsUpdate = true;
    this.glowA.needsUpdate = true;

    // the hats drive the pixel chase; accumulate so a change of speed never jumps
    if (!still) this.chaseAt = (this.chaseAt + ctx.dt * ((hot ? 12 : tense ? 9 : 3) + 22 * high * amp)) % 960;
    this.stripData.forEach(({ run, along }, i) => {
      const chase = Math.max(0, Math.cos((along - this.chaseAt + run * 2) * (Math.PI / 4))) ** 4;
      const c = this.colour.copy(GOLD);
      if (tm > 0.01) c.lerp(ICE, tm);
      if (hm > 0.01) c.lerp(pair[Math.abs(Math.floor((along - this.chaseAt) / 8)) % 2]!, hm);
      const shimmer = high * amp * ((along * 7 + run * 3 + Math.floor(this.chaseAt)) % 5 === 0 ? 1.6 : 0);
      this.strips.setColorAt(i, c.multiplyScalar(0.12 + chase * (0.7 + 1.1 * this.level) + 0.35 * bass * hm + shimmer));
    });
    this.strips.instanceColor!.needsUpdate = true;
  }
}
