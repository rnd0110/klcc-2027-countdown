import * as THREE from 'three';
import type { QualityTier, Vec3 } from '../core/types';
import type { Rng } from '../core/rng';
import { range } from '../core/rng';
import type { FrameContext, SceneModule } from './types';

const CAP = 720;
/** One gentle breeze for all the burst smoke. */
export const WIND: Vec3 = [1.3, 0.12, 0];

export interface Puff { p: Vec3; v: Vec3; life: number; size: [number, number]; alpha: number; warm: number; delay?: number; glow?: [number, number, number]; drift?: boolean }

/** Soft analytic billboards: hit puffs, thin smoke and the collapse dust ring. */
export class Smoke implements SceneModule {
  readonly root: THREE.Mesh;
  private head = 0;
  private a: THREE.InstancedBufferAttribute;
  private b: THREE.InstancedBufferAttribute;
  private c: THREE.InstancedBufferAttribute;
  private d: THREE.InstancedBufferAttribute;
  private mat: THREE.ShaderMaterial;

  constructor() {
    const geo = new THREE.InstancedBufferGeometry();
    const quad = new THREE.PlaneGeometry(2, 2);
    geo.setAttribute('position', quad.getAttribute('position'));
    geo.setIndex(quad.getIndex());
    const make = () => new THREE.InstancedBufferAttribute(new Float32Array(CAP * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.a = make(); this.b = make(); this.c = make(); this.d = make();
    geo.setAttribute('aA', this.a);
    geo.setAttribute('aB', this.b);
    geo.setAttribute('aC', this.c);
    geo.setAttribute('aD', this.d);
    geo.instanceCount = CAP;
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uBurstAt: { value: Array.from({ length: 4 }, () => new THREE.Vector4(0, 0, 0, -99)) },
        uBurstC: { value: Array.from({ length: 4 }, () => new THREE.Color(0, 0, 0)) },
      },
      vertexShader: /* glsl */ `
        attribute vec4 aA, aB, aC, aD; uniform float uTime; uniform vec4 uBurstAt[4]; uniform vec3 uBurstC[4]; varying vec3 vLive; varying vec2 vUv; varying float vA, vWarm, vY, vSeed, vAge; varying vec3 vGlow;
        void main(){
          float age = uTime - aA.w, n = age / max(aB.w, .001);
          if (aB.w <= 0. || n < 0. || n >= 1.) { gl_Position = vec4(2.,2.,2.,1.); return; }
          vec3 p = aA.xyz + aB.xyz * (1. - exp(-.55 * age)) / .55 + vec3(${WIND.map((n) => n.toFixed(3)).join(', ')}) * age * aD.w;
          float s = mix(aC.x, aC.y, 1. - pow(1. - n, 2.));
          vec4 mv = viewMatrix * vec4(p, 1.); mv.xy += position.xy * s; gl_Position = projectionMatrix * mv;
          // the nearest burst still burning lights the drifting smoke
          float best = 1e9; vLive = vec3(0.);
          for (int i = 0; i < 4; i++) {
            float since = uTime - uBurstAt[i].w, dist = distance(p, uBurstAt[i].xyz);
            if (since < 0. || since > 1.4 || dist > best) continue;
            best = dist; vLive = uBurstC[i] * pow(1. - since / 1.4, 2.) * exp(-dist * dist / 2200.) * aD.w;
          }
          vUv = position.xy; vGlow = aD.rgb; vSeed = fract(aA.x * 7.31 + aA.w * 3.17 + aB.x); vAge = age; vY = p.y + position.y * s; vWarm = aC.w;
          vA = aC.z * smoothstep(0., .12, n) * (1. - smoothstep(.45, 1., n));
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vUv; varying float vA, vWarm, vY, vSeed, vAge; varying vec3 vGlow, vLive;
        float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h21(i), h21(i + vec2(1,0)), f.x), mix(h21(i + vec2(0,1)), h21(i + vec2(1,1)), f.x), f.y); }
        void main(){
          vec2 q = vUv * 2.1 + vSeed * 19. + vec2(0., vAge * .06);
          float billow = vn(q) * .62 + vn(q * 2.7) * .38;
          float d = length(vUv) + (billow - .5) * .55; float a = smoothstep(1., .1, d) * vA * (.45 + billow * .9);
          if (a < .002) discard;
          vec3 c = vec3(.030,.034,.046) + vec3(.16,.085,.03) * vWarm * exp(-max(vY,0.) * .12);
          // lit from within by the burst, fading as the stars burn out
          c += vGlow * exp(-vAge * 1.5) * (.35 + billow) * max(0., 1.15 - length(vUv));
          c += vLive * (.3 + billow * .5);
          gl_FragColor = vec4(c, a);
        }`,
    });
    this.root = new THREE.Mesh(geo, this.mat);
    this.root.frustumCulled = false;
    this.root.renderOrder = 2;
  }

  private now = 0;

  puff(p: Puff): void {
    const i = this.head++ % CAP;
    (this.a.array as Float32Array).set([...p.p, this.now + (p.delay ?? 0)], i * 4);
    (this.b.array as Float32Array).set([...p.v, p.life], i * 4);
    (this.c.array as Float32Array).set([...p.size, p.alpha, p.warm], i * 4);
    (this.d.array as Float32Array).set([...(p.glow ?? [0, 0, 0]), p.drift ? 1 : 0], i * 4);
    for (const attr of [this.a, this.b, this.c, this.d]) { attr.addUpdateRange(i * 4, 4); attr.needsUpdate = true; }
  }

  private burstHead = 0;
  /** Registers a live burst for the drifting smoke to catch. */
  light(at: Vec3, rgb: [number, number, number]): void {
    const i = this.burstHead++ % 4;
    (this.mat.uniforms.uBurstAt!.value as THREE.Vector4[])[i]!.set(...at, this.now);
    (this.mat.uniforms.uBurstC!.value as THREE.Color[])[i]!.setRGB(rgb[0] * 0.07, rgb[1] * 0.07, rgb[2] * 0.07);
  }

  /** The low ring of dust: out to r 55, 18 high, lit warm from beneath. */
  dustRing(r: Rng): void {
    for (let i = 0; i < 90; i++) {
      const side = i % 2 ? 1 : -1;
      const a = r() * Math.PI * 2;
      const speed = range(r, 10, 27);
      this.puff({
        p: [side * 10.4 + Math.cos(a) * 3, range(r, 1, 6), Math.sin(a) * 3],
        v: [Math.cos(a) * speed, range(r, 0.3, 4), Math.sin(a) * speed * 0.6],
        life: range(r, 6, 9), size: [3, range(r, 9, 15)], alpha: range(r, 0.45, 0.75), warm: range(r, 0.3, 1), delay: r() * 1.6,
      });
    }
  }

  clear(): void {
    (this.b.array as Float32Array).fill(0);
    this.b.clearUpdateRanges();
    this.b.needsUpdate = true;
  }

  update(ctx: FrameContext): void {
    this.now = ctx.time;
    this.mat.uniforms.uTime!.value = ctx.time;
  }
  setQuality(_t: QualityTier): void {}
  dispose(): void { this.root.geometry.dispose(); this.mat.dispose(); }
}
