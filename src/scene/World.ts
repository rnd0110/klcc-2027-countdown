import type { Star } from './fireworks/shells';
import * as THREE from 'three';
import type { CameraShot, Phase, QualityTier, TowerStatus, Vec3 } from '../core/types';
import type { SharedEvents } from '../core/PartyEventBus';
import type { Scheduler } from '../core/Scheduler';
import { mulberry32 } from '../core/rng';
import { SceneManager } from './SceneManager';
import { CameraDirector } from './CameraDirector';
import { PostFX } from './PostFX';
import { Environment } from './Environment';
import { QualityManager, TIER } from './QualityManager';
import { Sky } from './world/Sky';
import { Lake } from './world/Lake';
import { Skyline, landmarkProxies, type LandmarkId } from './world/Skyline';
import { createExposureDuck } from './exposure';
import { Fountains } from './world/Fountains';
import { ConcertStage } from './stage/ConcertStage';
import { SCREEN_Y } from './stage/LedScreen';
import { SCREEN } from './stage/layout';
import { SCREEN_PX } from '../features/YouTubeStage';
import { KlccTowers } from './towers/KlccTowers';
import { TOWER_X } from './towers/towerGeometry';
import { REBUILD_SECONDS } from './towers/collapse';
import { FireworksSystem } from './fireworks/FireworksSystem';
import { PALETTES } from './fireworks/palettes';
import { Smoke } from './Smoke';
import { Debris } from './Debris';
import { PointerInput, type PointerDeps } from './PointerInput';
import type { FrameContext, ShellSpec } from './types';

export interface WorldHooks {
  onLaunch(spec: ShellSpec): void;
  onBurst(spec: ShellSpec): void;
  onSplash(): void;
  onFlash(amount: number): void;
  onFade(opacity: number): void;
  onQuality(tier: QualityTier): void;
}

const BLOOM: Record<Phase, number> = { countdown: 0.36, final10: 0.4, celebrating: 0.4 };

/** Everything 3D, behind one small surface. */
export class World {
  readonly camera: CameraDirector;
  readonly stage = new ConcertStage();
  private manager: SceneManager;
  private post: PostFX;
  private env: Environment;
  private quality: QualityManager;
  private sky = new Sky();
  private lake: Lake;
  private fountains = new Fountains();
  private fx: FireworksSystem;
  private towers: KlccTowers;
  private pointer: PointerInput | null = null;
  private w = 1;
  private h = 1;
  private canvas: HTMLCanvasElement;
  private rebuildAt = 0;
  private exposure = createExposureDuck();
  private centerEl: HTMLElement | null = null;
  private projA = new THREE.Vector3();
  private projB = new THREE.Vector3();

  constructor(canvas: HTMLCanvasElement, scheduler: Scheduler, private hooks: WorldHooks) {
    this.canvas = canvas;
    this.quality = new QualityManager((t) => this.setQuality(t));
    const tier = this.quality.tier;
    this.manager = new SceneManager(canvas);
    const { scene, camera, renderer } = this.manager;
    this.camera = new CameraDirector(camera);
    this.camera.onFade = (o) => hooks.onFade(o);
    this.env = new Environment(renderer, scene);
    this.lake = new Lake(camera, tier);
    const smoke = new Smoke();
    const debris = new Debris();
    this.fx = new FireworksSystem(tier, scheduler.scope('fx'), {
      onLaunch: (s, from, flight) => {
        if (s.quiet) return;
        // faint smoke left behind by the climbing shell
        for (let i = 1; i <= 5; i++) {
          const k = i / 7;
          smoke.puff({
            p: [from[0] + (s.target[0] - from[0]) * k, from[1] + (s.target[1] - from[1]) * k * (2 - k), from[2] + (s.target[2] - from[2]) * k],
            v: [0.5, 0.3, 0], life: 3, size: [0.3, 2.4], alpha: 0.16, warm: 0, delay: flight * k, glow: [0.12, 0.07, 0.02],
          });
        }
        hooks.onLaunch({ ...s, from });
      },
      onBurst: (s) => {
        const colour = PALETTES[s.palette][0];
        const big = s.mega || s.type === 'mega';
        this.env.burst(s.target, colour, big ? 1300 : 800);
        this.exposure.hit(big && !s.quiet);
        if (s.quiet) return;
        if (big) this.stage.punch();
        smoke.light(s.target, colour);
        // soft smoke, backlit by its own burst, that lingers and drifts downwind
        const glow: [number, number, number] = [colour[0] * 0.05, colour[1] * 0.05, colour[2] * 0.05];
        const count = big ? 12 : 8;
        for (let i = 0; i < count; i++) {
          const a = i * 2.4 + s.seed;
          const d = (big ? 15 : 9) * Math.sqrt((i + 0.5) / count);
          const size = (big ? 7 : 5) + (i % 3);
          smoke.puff({
            p: [s.target[0] + Math.cos(a) * d, s.target[1] + Math.sin(a) * d * 0.7, s.target[2] - 2],
            v: [Math.cos(a) * 1.2, Math.sin(a) * 0.8 - 0.2, 0], life: 6 + (i % 4), size: [size, size * 2.5], alpha: 0.05 + (i % 3) * 0.025, warm: 0, glow, drift: true,
          });
        }
        this.sky.flash(s.mega ? 0.3 : 0.15, colour);
        if (s.type === 'mega') this.camera.shake(0.35);
        hooks.onBurst(s);
      },
    });
    this.towers = new KlccTowers({
      fx: this.fx, smoke, debris, scope: scheduler.scope('towers'),
      shake: (t) => this.camera.shake(t),
      setShakeFloor: (t) => this.camera.setShakeFloor(t),
      flash: (a) => hooks.onFlash(a),
      splash: () => hooks.onSplash(),
    });
    for (const m of [this.sky, new Skyline(), this.env, this.lake, this.fountains, this.towers, this.stage, smoke, debris]) this.manager.add(m);
    scene.add(this.fx.root);
    this.post = new PostFX(renderer, scene, camera, tier);
    this.stage.setQuality(tier);
    canvas.addEventListener('webglcontextrestored', () => {
      this.env.dispose();
      this.env = new Environment(renderer, scene);
      this.manager.add(this.env);
      this.post.setQuality(this.quality.tier === 'low' ? 'medium' : 'low');
      this.post.setQuality(this.quality.tier);
      this.manager.lost = false;
    });
  }

  /**
   * Positions the centre concert screen by projecting its 3D stage corners directly to 2D CSS
   * pixels every frame. Avoids CSS3D matrix3d/1-over-DPR iframe bugs on iOS Safari and Retina.
   */
  mountScreen(el: HTMLElement): void {
    this.centerEl = el;
    this.manager.renderer.domElement.after(el);
    this.projectCenterScreen();
  }

  /** Mounts an extra CSS3D element (e.g. angled left/right wing screens). */
  mountElement(...a: Parameters<SceneManager['mountElement']>): THREE.Object3D {
    return this.manager.mountElement(...a);
  }

  /** Projects the 3D centre stage wall into exact CSS px so the iframe sits cleanly inside the truss. */
  private projectCenterScreen(): void {
    const el = this.centerEl;
    if (!el || this.w <= 1 || this.h <= 1) return;
    const cam = this.manager.camera;
    const narrow = this.w < 720 && this.h > this.w;
    // Match 16:9 inside the 24x10.5 wall on desktop; fill wall width on portrait phones cleanly above arms
    const worldH = narrow ? SCREEN.w * (SCREEN_PX.h / SCREEN_PX.w) : SCREEN.h;
    const worldW = narrow ? SCREEN.w : SCREEN.h * (SCREEN_PX.w / SCREEN_PX.h);
    const cy = narrow ? SCREEN_Y - SCREEN.h / 2 + worldH / 2 : SCREEN_Y;
    const z = SCREEN.z + 0.2;
    this.projA.set(-worldW / 2, cy + worldH / 2, z).project(cam);
    this.projB.set(worldW / 2, cy - worldH / 2, z).project(cam);
    // Behind camera (e.g. final10 gateway shot) -> keep offscreen without display:none
    if (this.projA.z > 1 || this.projB.z > 1) return;
    const x1 = ((this.projA.x + 1) * 0.5) * this.w;
    const y1 = ((1 - this.projA.y) * 0.5) * this.h;
    const x2 = ((this.projB.x + 1) * 0.5) * this.w;
    const y2 = ((1 - this.projB.y) * 0.5) * this.h;
    const left = Math.min(x1, x2);
    const top = Math.min(y1, y2);
    const width = Math.max(2, Math.abs(x2 - x1));
    const height = Math.max(2, Math.abs(y2 - y1));
    el.style.width = `${width.toFixed(1)}px`;
    el.style.height = `${height.toFixed(1)}px`;
    el.style.transform = `translate3d(${left.toFixed(1)}px, ${top.toFixed(1)}px, 0)`;
  }

  attachPointer(canvas: HTMLCanvasElement, deps: Omit<PointerDeps, 'camera' | 'proxies' | 'canHitTower' | 'parallax' | 'landmarks'>): void {
    this.pointer = new PointerInput(canvas, {
      ...deps,
      camera: this.manager.camera,
      proxies: this.towers.hitProxies,
      landmarks: landmarkProxies(),
      canHitTower: () => this.towers.status === 'standing',
      parallax: (x, y) => this.camera.setPointer(x, y),
    });
  }

  start(context: () => Omit<FrameContext, 'time' | 'dt' | 'tier'> & { msToZero: number; fft: Uint8Array | null }): void {
    this.stage.setFftSource(() => this.fftData);
    this.manager.start((time, dt, raw) => {
      // Self-heal if CSS/mobile viewport settled after first paint (prevents iOS 300x150 stretch)
      const cw = Math.round(this.canvas.clientWidth || innerWidth);
      const ch = Math.round(this.canvas.clientHeight || innerHeight);
      if (cw > 0 && ch > 0 && (cw !== this.w || ch !== this.h)) this.resize(cw, ch);
      const c = context();
      this.fftData = c.fft;
      const ctx: FrameContext = { time, dt, tier: this.quality.tier, phase: c.phase, beat: c.beat, bass: c.bass, mid: c.mid, high: c.high, reducedMotion: c.reducedMotion };
      this.quality.frame(raw, c.msToZero);
      this.pointer?.update();
      this.camera.reducedMotion = c.reducedMotion;
      this.camera.update(ctx);
      this.projectCenterScreen();
      this.manager.renderElements();
      if (this.manager.lost) return;
      this.manager.updateModules(ctx);
      this.fx.overdrive = this.stage.lights.overdrive;
      this.fx.update(ctx, this.manager.camera);
      this.post.setStrength(BLOOM[c.phase], dt);
      this.manager.renderer.toneMappingExposure = this.exposure.step(dt);
      this.post.render();
    });
  }
  private fftData: Uint8Array | null = null;

  resize(w: number, h: number): void {
    this.w = w;
    this.h = h;
    const ratio = Math.min(devicePixelRatio || 1, TIER[this.quality.tier].ratio);
    this.manager.resize(w, h, ratio);
    this.camera.resize(w, h);
    this.post.setSize(w, h, ratio);
    this.lake.resize(w, h);
    this.fx.setViewport(w, h, ratio);
    this.fountains.setPixelRatio(ratio * (h / 900));
    this.stage.setPixelRatio(ratio * (h / 900));
    this.sky.setPixelRatio(ratio);
    this.projectCenterScreen();
  }

  private setQuality(t: QualityTier): void {
    this.manager.setQuality(t);
    this.fx.setQuality(t);
    this.post.setQuality(t);
    this.resize(this.w, this.h);
    this.hooks.onQuality(t);
  }

  // ───────── show controls ─────────
  launch(s: ShellSpec): void { this.fx.launch(s); }
  burst(s: ShellSpec): void { this.fx.burst(s); }
  rockets(): number { return this.fx.inFlight; }
  ignite(intense: boolean, seed: number): void { this.towers.ignite(intense, seed); }
  clearEffects(): void { this.fx.clear(); }
  /** Hand-placed stars, such as the digits spelled over the towers. */
  stream(stars: Star[]): void { this.fx.stream(stars); }
  /** Fan volleys (and, in the show, a shell) from one of the background towers. */
  landmarkVolley(which: LandmarkId, seed: number, level: 'preheat' | 'show'): void { this.fx.landmark(which, seed, level); }

  hit(h: SharedEvents['tower:damage'], hpAfter: number): void {
    this.towers.applyHit(h, hpAfter);
    const x = h.side === 'L' ? -TOWER_X : TOWER_X;
    this.sky.flash(0.25, PALETTES.ember[0]);
    this.env.burst([x, h.y, 8], PALETTES.ember[0], 300);
  }

  setTowerStatus(status: TowerStatus, seed: number, phaseShot: CameraShot): void {
    if (status === 'collapsing') {
      this.towers.collapse(seed);
      this.camera.setFalling(true);
      this.camera.moveTo('collapse', 3);
    } else if (status === 'collapsed') {
      this.camera.moveTo('aftermath', 5);
    } else if (status === 'rebuilding') {
      this.rebuildAt = performance.now();
      this.camera.setFalling(false);
      this.towers.rebuild();
      this.camera.moveTo('rebuild', 1.2);
    } else {
      const finishedRebuild = this.rebuildAt && performance.now() - this.rebuildAt >= (REBUILD_SECONDS - 0.3) * 1000;
      this.rebuildAt = 0;
      this.camera.setFalling(false);
      if (finishedRebuild) this.camera.moveTo(phaseShot, 3);
      else {
        this.towers.reset();
        if (this.camera.shot === 'collapse' || this.camera.shot === 'aftermath' || this.camera.shot === 'rebuild') this.camera.moveTo(phaseShot, 1.6);
      }
    }
  }

  /** A damage record for a shell that burst on a tower. */
  static damageFor(s: ShellSpec): SharedEvents['tower:damage'] {
    const [x, y, z] = s.target as Vec3;
    const side = x < 0 ? 'L' : 'R';
    const local = x - (side === 'L' ? -TOWER_X : TOWER_X);
    const r = mulberry32(s.seed);
    const azimuth = Math.abs(z) + Math.abs(local) < 0.01 ? 1 + r() : Math.atan2(Math.max(z, 0.5), local);
    return { amount: s.mega ? 26 : 16, side, azimuth, y: THREE.MathUtils.clamp(y, 8, 72) };
  }
}
