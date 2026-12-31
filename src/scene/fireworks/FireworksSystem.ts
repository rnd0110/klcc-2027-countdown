import * as THREE from 'three';
import type { QualityTier, Vec3 } from '../../core/types';
import { mulberry32, range, type Rng } from '../../core/rng';
import type { Scope } from '../../core/Scheduler';
import type { EmitterSpec, FrameContext, SceneModule, ShellSpec } from '../types';
import { PALETTES, autoPalette } from './palettes';
import { buildShell, type Star } from './shells';
import { headFragment, headVertex, starFragment, starVertex } from './starShader';
import { Flashes } from './Flashes';
import { Shockwaves } from './Shockwaves';
import { LANDMARKS, type LandmarkId } from '../world/Skyline';
import { createDeck, paletteFor } from './palettes';
import { MAX_ROCKETS, volley } from './barrage';

const CAPACITY: Record<QualityTier, number> = { high: 49152, medium: 24576, low: 8192 };
const DENSITY: Record<QualityTier, number> = { high: 1, medium: 0.75, low: 0.45 };
const SEG = 10;
const LAYOUT = { aP0: 3, aV0: 3, aTime: 4, aColA: 3, aColB: 3, aMisc: 4 } as const;
type Attr = keyof typeof LAYOUT;

export const LAUNCH_POINTS: Vec3[] = [[-34, 0, 18], [34, 0, 18], [-20, 0, 24], [20, 0, 24], [0, 2.4, 9]];

export interface FxHooks {
  onLaunch(spec: ShellSpec, from: Vec3, flight: number): void;
  onBurst(spec: ShellSpec): void;
}

export class FireworksSystem implements SceneModule {
  readonly root = new THREE.Group();
  readonly rings = new Shockwaves();
  private flashes = new Flashes();
  private heads: THREE.Mesh;
  private headMaterial: THREE.ShaderMaterial;
  private geo!: THREE.InstancedBufferGeometry;
  private mesh: THREE.Mesh;
  private buffers = {} as Record<Attr, THREE.InstancedBufferAttribute>;
  private material: THREE.ShaderMaterial;
  private capacity = 0;
  private head = 0;
  private used = 0;
  private live: { n: number; expiry: number }[] = [];
  private epoch = performance.now();
  private tier: QualityTier;
  private rockets = 0;
  private filled = 0;
  private volleys = 0;
  private nextVolley = 0;
  /** Set by the world while the show is in overdrive. */
  overdrive = false;

  constructor(tier: QualityTier, private scope: Scope, private hooks: FxHooks) {
    this.tier = tier;
    this.material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { uTime: { value: 0 }, uRes: { value: new THREE.Vector2(1, 1) }, uPx: { value: 1 }, uGain: { value: 1 } },
      vertexShader: starVertex, fragmentShader: starFragment,
    });
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
    this.headMaterial = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: this.material.uniforms, vertexShader: headVertex, fragmentShader: headFragment,
    });
    this.heads = new THREE.Mesh(new THREE.BufferGeometry(), this.headMaterial);
    this.heads.frustumCulled = false;
    this.heads.renderOrder = 3;
    this.root.add(this.mesh, this.heads, this.rings.root, this.flashes.root);
    this.build(CAPACITY[tier]);
  }

  private build(capacity: number): void {
    this.capacity = capacity;
    this.geo = new THREE.InstancedBufferGeometry();
    const pos: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i <= SEG; i++) {
      pos.push(i / SEG, -1, 0, i / SEG, 1, 0);
      if (i < SEG) {
        const a = i * 2;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    this.geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    this.geo.setIndex(idx);
    for (const name of Object.keys(LAYOUT) as Attr[]) {
      const attr = new THREE.InstancedBufferAttribute(new Float32Array(capacity * LAYOUT[name]), LAYOUT[name]);
      attr.setUsage(THREE.DynamicDrawUsage);
      this.buffers[name] = attr;
      this.geo.setAttribute(name, attr);
    }
    this.geo.instanceCount = 0;
    // a camera-facing head per star, reading the very same instance buffers as its tail
    const head = new THREE.InstancedBufferGeometry();
    head.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3));
    head.setIndex([0, 1, 2, 2, 1, 3]);
    for (const name of Object.keys(LAYOUT) as Attr[]) head.setAttribute(name, this.buffers[name]);
    head.instanceCount = 0;
    this.heads.geometry.dispose();
    this.heads.geometry = head;
    this.mesh.geometry.dispose();
    this.mesh.geometry = this.geo;
    this.head = 0;
    this.used = 0;
    this.filled = 0;
    this.live = [];
  }

  /** Only the part of the ring that has ever been written is drawn. */
  private draw(n: number): void {
    this.filled = n;
    this.geo.instanceCount = n;
    (this.heads.geometry as THREE.InstancedBufferGeometry).instanceCount = n;
  }

  /** Seconds since the (rebasable) epoch — the shader clock. */
  private get t(): number { return (performance.now() - this.epoch) / 1000; }
  get inFlight(): number { return this.rockets; }
  get liveStars(): number { return this.used; }

  setViewport(w: number, h: number, pixelRatio: number): void {
    (this.material.uniforms.uRes!.value as THREE.Vector2).set(w * pixelRatio, h * pixelRatio);
    this.material.uniforms.uPx!.value = (h * pixelRatio) / 900;
  }

  private expire(): void {
    const now = this.t;
    while (this.live.length && this.live[0]!.expiry <= now) this.used -= this.live.shift()!.n;
  }

  /** Writes stars into the ring buffer, scaling down rather than overwriting living ones. */
  private write(stars: Star[]): void {
    this.expire();
    const n = Math.min(stars.length, this.capacity - this.used);
    if (n <= 0) return;
    const now = this.t;
    const step = stars.length / n;
    const start = this.head;
    let expiry = now;
    const b = this.buffers;
    for (let j = 0; j < n; j++) {
      const s = stars[Math.floor(j * step)]!;
      const i = (start + j) % this.capacity;
      const born = now + s.delay;
      (b.aP0.array as Float32Array).set(s.p, i * 3);
      (b.aV0.array as Float32Array).set(s.v, i * 3);
      (b.aTime.array as Float32Array).set([born, s.life, s.k, s.g], i * 4);
      (b.aColA.array as Float32Array).set(s.a, i * 3);
      (b.aColB.array as Float32Array).set(s.b, i * 3);
      (b.aMisc.array as Float32Array).set([s.size, s.trail, s.strobe, s.seed], i * 4);
      expiry = Math.max(expiry, born + s.life);
    }
    this.head = (start + n) % this.capacity;
    this.used += n;
    this.draw(Math.max(this.filled, Math.min(this.capacity, start + n)));
    this.live.push({ n, expiry });
    const first = Math.min(n, this.capacity - start);
    for (const name of Object.keys(LAYOUT) as Attr[]) {
      const size = LAYOUT[name];
      b[name].addUpdateRange(start * size, first * size);
      if (n > first) b[name].addUpdateRange(0, (n - first) * size);
      b[name].needsUpdate = true;
    }
  }

  private thin(stars: Star[]): Star[] {
    const keep = DENSITY[this.tier];
    if (keep >= 1) return stars;
    return stars.filter((_, i) => Math.floor(i * keep) !== Math.floor((i + 1) * keep));
  }

  /** Rocket now, burst after its flight time. */
  launch(s: ShellSpec): void {
    const r = mulberry32(s.seed);
    const from = s.from ?? LAUNCH_POINTS[Math.floor(r() * LAUNCH_POINTS.length)]!;
    const T = range(r, 1.3, 1.7);
    const k = 0.02;
    const g = 2;
    const vt = -g / k;
    const factor = k / (1 - Math.exp(-k * T));
    const v: Vec3 = [
      (s.target[0] - from[0]) * factor,
      vt + (s.target[1] - from[1] - vt * T) * factor,
      (s.target[2] - from[2]) * factor,
    ];
    const [a, b] = PALETTES.champagne;
    const stars: Star[] = [{ p: from, v, delay: 0, life: T * 1.02, k, g, a, b, size: s.type === 'palm' ? 4.2 : 2.5, trail: s.type === 'palm' ? 0.8 : 0.42, strobe: 0, seed: r() }];
    // micro sparks shed along the climb
    for (let i = 0; i < 42; i++) {
      const at = range(r, 0.04, 0.92) * T;
      const d = (1 - Math.exp(-k * at)) / k;
      stars.push({
        p: [from[0] + v[0] * d, from[1] + (v[1] - vt) * d + vt * at, from[2] + v[2] * d],
        v: [range(r, -4, 4), range(r, -5, 2), range(r, -4, 4)],
        delay: at, life: range(r, 0.25, 0.85), k: 1.8, g: 9, a: b, b, size: range(r, 0.35, 0.75), trail: 0.1, strobe: 0, seed: r(),
      });
    }
    this.write(stars);
    this.rockets++;
    this.hooks.onLaunch(s, from, T);
    this.scope.after(T, () => {
      this.rockets--;
      this.burst(s);
    });
  }

  burst(s: ShellSpec): void {
    const r = mulberry32((s.seed ^ 0x9e3779b9) >>> 0);
    let stars = this.thin(buildShell(s, r));
    // distant barrage shells read as full with two stars in three
    if (s.quiet) stars = stars.filter((_, i) => i % 3 !== 2);
    this.write(stars);
    const big = s.mega || s.type === 'mega';
    this.flashes.spawn(s.target, PALETTES[s.palette][0], big ? 25 : 15, performance.now() / 1000);
    if (s.mega || s.type === 'mega' || s.hitsTower) this.rings.spawn(s.target, performance.now() / 1000);
    this.hooks.onBurst(s);
  }

  /** A fan of comets off a background tower; in the show it also throws a shell above it. */
  landmark(which: LandmarkId, seed: number, level: 'preheat' | 'show'): void {
    const r = mulberry32(seed);
    const at = LANDMARKS[which];
    const show = level === 'show';
    const palette = autoPalette(r);
    const fans = show ? 7 : 5;
    for (let i = 0; i < fans; i++) {
      const lean = (i / (fans - 1) - 0.5) * 1.7;
      this.emit({
        origin: at.launch, dir: [Math.sin(lean), Math.cos(lean), 0], spread: 0.04, speed: [30, show ? 56 : 42],
        count: show ? 16 : 9, life: [1.1, 1.9], drag: 1.3, gravity: 9, palette: i % 2 ? 'champagne' : palette, size: 2.2, trail: 0.5,
      }, (seed + i * 101) >>> 0);
    }
    this.flashes.spawn(at.launch, PALETTES[palette][0], show ? 17 : 10, performance.now() / 1000);
    if (!show) return;
    const deck = createDeck(r);
    let type = deck();
    // the big multi-break shell belongs to the barges over the lake
    if (type === 'mega') type = deck();
    const [x, y, z] = at.launch;
    this.launch({
      type, palette: paletteFor(type, r), from: at.launch, target: [x + range(r, -26, 26), y + range(r, 30, 60), z + range(r, -8, 8)],
      seed: (r() * 4294967296) >>> 0, mega: false, hitsTower: false,
    });
  }

  emit(e: EmitterSpec, seed: number): void {
    const r: Rng = mulberry32(seed);
    const [a, b] = PALETTES[e.palette];
    const dir = new THREE.Vector3(...e.dir).normalize();
    const v = new THREE.Vector3();
    const stars: Star[] = [];
    const count = Math.max(1, Math.round(e.count * DENSITY[this.tier]));
    for (let i = 0; i < count; i++) {
      v.set(range(r, -1, 1), range(r, -1, 1), range(r, -1, 1)).multiplyScalar(e.spread).add(dir).normalize().multiplyScalar(range(r, e.speed[0], e.speed[1]));
      stars.push({
        p: e.origin, v: [v.x, v.y, v.z], delay: r() * 0.15, life: range(r, e.life[0], e.life[1]), k: e.drag, g: e.gravity,
        a, b, size: e.size, trail: e.trail, strobe: 0, seed: r(),
      });
    }
    this.write(stars);
  }

  /** A paced stream, for fountains and the bridge waterfall. */
  stream(stars: Star[]): void { this.write(this.thin(stars)); }

  randomPalette(seed: number) { return autoPalette(mulberry32(seed)); }

  clear(): void {
    this.scope.cancel();
    this.rockets = 0;
    this.overdrive = false;
    this.nextVolley = 0;
    this.build(this.capacity);
    this.rings.clear();
    this.flashes.clear();
  }

  /** Non-stop volleys from every launch site while the party runs. */
  private barrage(ctx: FrameContext): void {
    if (ctx.phase !== 'celebrating' && !this.overdrive) {
      this.nextVolley = 0;
      return;
    }
    const now = this.t;
    if (now < this.nextVolley) return;
    const full = this.tier === 'high' ? 1 : this.tier === 'medium' ? 1.4 : 2.4;
    this.nextVolley = now + (ctx.reducedMotion ? 2.4 : (this.overdrive ? 0.55 : 0.8) * full);
    const n = this.volleys++;
    volley(n, (Math.imul(n + 1, 2654435761) ^ 2027) >>> 0).forEach((shell) => {
      if (this.rockets < MAX_ROCKETS) this.launch(shell);
    });
  }

  update(ctx: FrameContext, camera?: THREE.Camera): void {
    this.expire();
    if (this.used === 0 && this.rockets === 0) {
      if (this.filled) { this.head = 0; this.draw(0); }
      if (this.t > 1800) this.epoch = performance.now();
    }
    this.barrage(ctx);
    this.material.uniforms.uTime!.value = this.t;
    // a full sky of additive ribbons would white out: ease brightness down as it fills
    this.material.uniforms.uGain!.value = Math.max(0.28, 1 / (1 + Math.max(0, this.used - 1200) / 5200));
    if (camera) {
      this.rings.update(performance.now() / 1000, camera);
      this.flashes.update(performance.now() / 1000, camera);
    }
  }

  setQuality(t: QualityTier): void {
    this.tier = t;
    if (CAPACITY[t] !== this.capacity) this.build(CAPACITY[t]);
  }

  dispose(): void {
    this.scope.cancel();
    this.geo.dispose();
    this.heads.geometry.dispose();
    this.material.dispose();
    this.headMaterial.dispose();
  }
}
