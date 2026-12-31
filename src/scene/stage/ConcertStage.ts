import * as THREE from 'three';
import type { QualityTier } from '../../core/types';
import { disposeTree, type FrameContext, type SceneModule } from '../types';
import { LedScreen, SCREEN_Y } from './LedScreen';
import { DECK, HEADER_Y, INNER_TOWER_X, PORTAL_HALF, SCREEN, WING } from './layout';
import { Lasers } from './Lasers';
import { Sparkulars } from './Sparkulars';
import { PHRASE_PAIRS, Searchlights } from './Searchlights';
import { Crowd } from './Crowd';
import { StageLights } from './StageLights';
import { buildPerformers, screenSpill } from './Performers';

/** A black architectural portal floating on the lake. */
export class ConcertStage implements SceneModule {
  readonly root = new THREE.Group();
  readonly crowd = new Crowd();
  readonly lights = new Searchlights();
  private rig = new StageLights();
  private screen = new LedScreen();
  private lasers = new Lasers();
  private sparks = new Sparkulars();
  private energy = 0.15;
  private performers: THREE.Group[] = [];
  private videoAccent = false;
  private bannerWanted = true;
  private videoShowing = false;
  private fft: (() => Uint8Array | null) | null = null;

  constructor() {
    const matte = new THREE.MeshStandardMaterial({ color: 0x0b0d12, roughness: 0.85, metalness: 0.3 });
    const flat = new THREE.MeshBasicMaterial({ color: 0x010102 });
    const rim = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.3, 1, 0.5) });
    const deck = new THREE.Mesh(new THREE.BoxGeometry(DECK.width, 1, DECK.depth), matte);
    deck.position.set(0, 0.2, DECK.z);
    const front = DECK.z + DECK.depth / 2;
    const edge = new THREE.Mesh(new THREE.BoxGeometry(DECK.width, 0.07, 0.07), rim);
    edge.position.set(0, DECK.top + 0.02, front);
    this.root.add(deck, edge);

    // box-truss towers, a double header and the wing frames, all from one instanced bar
    const bars: [THREE.Vector3, THREE.Vector3][] = [];
    const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    const top = HEADER_Y + 1.4;
    const box = (cx: number) => {
      for (const dx of [-0.55, 0.55]) for (const dz of [-0.55, 0.55]) bars.push([v(cx + dx, 0.7, 42 + dz), v(cx + dx, top, 42 + dz)]);
      for (let y = 0.7; y < top - 0.1; y += 1.5) {
        bars.push([v(cx - 0.55, y, 42.55), v(cx + 0.55, Math.min(top, y + 1.5), 42.55)]);
        bars.push([v(cx - 0.55, y, 42.55), v(cx + 0.55, y, 42.55)]);
      }
    };
    [-PORTAL_HALF, -INNER_TOWER_X, INNER_TOWER_X, PORTAL_HALF].forEach(box);
    for (const y of [HEADER_Y, top]) for (const z of [41.45, 42.55]) bars.push([v(-PORTAL_HALF, y, z), v(PORTAL_HALF, y, z)]);
    const bays = 30;
    for (let i = 0; i < bays; i++) {
      const at = (k: number) => -PORTAL_HALF + (k / bays) * PORTAL_HALF * 2;
      bars.push([v(at(i), HEADER_Y, 42.55), v(at(i + 1), top, 42.55)]);
    }
    for (const side of [-1, 1]) {
      // a box-truss surround in the wing screen's own tilted plane
      const tilt = new THREE.Euler(0, -side * WING.yaw, 0);
      const at = (lx: number, ly: number, lz: number) => v(lx, ly, lz).applyEuler(tilt).add(v(side * WING.x, WING.y, WING.z));
      const w = WING.w / 2 + 0.35;
      const h = WING.h / 2 + 0.35;
      for (const lz of [-0.7, 0.06]) {
        bars.push([at(-w, -h, lz), at(w, -h, lz)], [at(-w, h, lz), at(w, h, lz)], [at(-w, -h, lz), at(-w, h, lz)], [at(w, -h, lz), at(w, h, lz)]);
        for (const lx of [-w + 1.2, w - 1.2]) bars.push([at(lx, -WING.y + 0.7, lz), at(lx, h + 0.9, lz)]);
      }
      for (let i = 0; i < 8; i++) {
        const x0 = -w + (i / 8) * w * 2;
        const x1 = x0 + w / 4;
        bars.push([at(x0, h, 0.06), at(x1, h + 0.55, 0.06)], [at(x0, h + 0.55, 0.06), at(x1, h + 0.55, 0.06)]);
      }
    }
    const truss = new THREE.InstancedMesh(new THREE.BoxGeometry(0.14, 1, 0.14), matte, bars.length);
    const d = new THREE.Object3D();
    bars.forEach(([a, b], i) => {
      d.position.copy(a).lerp(b, 0.5);
      d.quaternion.setFromUnitVectors(v(0, 1, 0), b.clone().sub(a).normalize());
      d.scale.set(1, a.distanceTo(b), 1);
      d.updateMatrix();
      truss.setMatrixAt(i, d.matrix);
    });
    this.root.add(truss);
    const led = new THREE.Mesh(new THREE.BoxGeometry(PORTAL_HALF * 2, 0.08, 0.08), rim);
    led.position.set(0, HEADER_Y - 0.05, 42.6);
    this.root.add(led, this.screen.root);

    // dark backdrop and riser under the screen, so the performers read against black
    const low = SCREEN_Y - SCREEN.h / 2;
    const width = SCREEN.w + 0.4;
    const backdrop = new THREE.Mesh(new THREE.PlaneGeometry(width, low - DECK.top), flat);
    backdrop.position.set(0, (low + DECK.top) / 2, 40.9);
    const riser = new THREE.Mesh(new THREE.BoxGeometry(width, 0.9, 1.4), matte);
    riser.position.set(0, 1.15, 42);
    const riserEdge = new THREE.Mesh(new THREE.BoxGeometry(width, 0.05, 0.05), rim);
    riserEdge.position.set(0, 1.6, 42.72);
    const sill = new THREE.Mesh(new THREE.BoxGeometry(width, 0.06, 0.06), rim);
    sill.position.set(0, low - 0.05, SCREEN.z);
    this.root.add(backdrop, riser, riserEdge, sill);

    // line arrays hung off the inner towers
    for (const side of [-1, 1]) {
      for (let i = 0; i < 8; i++) {
        const s = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.68, 1), matte);
        s.position.set(side * INNER_TOWER_X, HEADER_Y - 1 - i * 0.72, 43 + i * i * 0.035);
        s.rotation.x = i * 0.042;
        this.root.add(s);
      }
    }

    this.performers = buildPerformers();
    for (const p of this.performers) this.root.add(p);
    // the screen spills onto the deck, so it reads as part of the stage even on a dark frame
    this.root.add(screenSpill());
    this.root.add(this.crowd.root, this.lights.root, this.rig.root, this.lasers.root, this.sparks.root);
  }

  setFftSource(fn: () => Uint8Array | null): void { this.fft = fn; }
  setVideoAccent(on: boolean): void { this.videoAccent = on; }
  setBannerText(t: string): void { this.screen.setBannerText(t); }
  setBannerVisible(v: boolean): void { this.bannerWanted = v; this.syncBanner(); }
  setVideoShowing(on: boolean): void { this.videoShowing = on; this.syncBanner(); }
  private syncBanner(): void { this.screen.setBannerVisible(this.bannerWanted && !this.videoShowing); }
  setPixelRatio(p: number): void { this.crowd.setPixelRatio(p); }

  /** A climax burst overhead: ask the blinders for a punch (still rate limited). */
  punch(): void { this.rig.punch(); }

  update(ctx: FrameContext): void {
    this.performers.forEach((p, i) => {
      p.position.y = p.userData.baseY + (ctx.reducedMotion ? 0 : ctx.beat * 0.22 * (1 + (i % 2) * 0.4));
    });
    this.lights.update(ctx);
    this.rig.overdrive = this.lights.overdrive;
    this.rig.pair = this.lights.pair;
    this.crowd.setPalette(this.lights.pair, ctx.phase === 'celebrating' || this.lights.overdrive);
    this.rig.update(ctx);
    const hot = ctx.phase === 'celebrating' || this.lights.overdrive;
    this.energy += ((hot ? 1 : ctx.phase === 'final10' ? 0.55 : 0.15) - this.energy) * Math.min(1, ctx.dt * 2);
    const show = { pair: hot ? this.lights.pair : PHRASE_PAIRS[0]!, energy: this.energy, blind: this.rig.flash };
    this.screen.update(ctx.time, ctx.dt, ctx, this.videoAccent ? null : (this.fft?.() ?? null), show, ctx.reducedMotion);
    this.lasers.update(ctx, this.lights.pair, hot);
    this.sparks.update(ctx, hot);
    this.crowd.update(ctx);
  }
  setQuality(t: QualityTier): void { this.lights.setQuality(t); this.rig.setQuality(t); this.crowd.setQuality(t); this.lasers.setQuality(t); this.sparks.setQuality(t); }
  dispose(): void { disposeTree(this.root); }
}
