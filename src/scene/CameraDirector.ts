import * as THREE from 'three';
import type { CameraShot } from '../core/types';
import type { LocalEvents } from '../core/PartyEventBus';
import type { FrameContext } from './types';

interface Frame { fov: number; pos: THREE.Vector3; target: THREE.Vector3 }
type Def = [fov: number, pos: [number, number, number], target: [number, number, number]];

const SHOTS: Record<string, [desktop: Def, portrait: Def]> = {
  // spires top out near 27% of the height, leaving the upper sky to the countdown
  countdown: [[45, [0, 8, 176], [0, 53, 0]], [56, [0, 10, 172], [0, 54, 0]]],
  stage: [[40, [0, 9, 93], [0, 10.6, 41]], [50, [0, 9, 106], [0, 10.6, 41]]],
  finalA: [[54, [0, 4, 37], [0, 20, 0]], [74, [0, 4, 37], [0, 20, 0]]],
  finalB: [[50, [0, 3, 30], [0, 17, 0]], [70, [0, 3, 31], [0, 17, 0]]],
  celebrating: [[46, [-26, 8, 176], [0, 58, 0]], [64, [-12, 8, 178], [0, 50, 0]]],
  celebratingEnd: [[46, [26, 12, 176], [0, 58, 0]], [64, [12, 12, 178], [0, 50, 0]]],
  collapse: [[42, [34, 7, 142], [0, 40, 0]], [60, [24, 7, 150], [0, 34, 0]]],
  // higher than the spec table: at y 20 the stage screen hides the rubble completely
  aftermath: [[40, [18, 52, 130], [0, 12, 0]], [60, [10, 52, 140], [0, 14, 0]]],
  rebuild: [[40, [-40, 44, 150], [0, 36, 0]], [60, [-24, 44, 155], [0, 32, 0]]],
};
/** The path from countdown to the final shot must pass over the stage. */
const OVER_STAGE = [new THREE.Vector3(0, 30, 96), new THREE.Vector3(0, 27, 39)];

const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const ease = (t: number) => t * t * (3 - 2 * t);

export class CameraDirector {
  shot: CameraShot = 'countdown';
  private cur: Frame = { fov: 45, pos: new THREE.Vector3(0, 8, 176), target: new THREE.Vector3(0, 53, 0) };
  private move: { from: Frame; t: number; dur: number; curve: THREE.CatmullRomCurve3 | null } | null = null;
  private clock = 0;
  private aspect = 16 / 9;
  private w = 1;
  private h = 1;
  private inset = { x: 0, y: 0, vx: 0, vy: 0 };
  private insetGoal = { x: 0, y: 0 };
  private pointer = { x: 0, y: 0, vx: 0, vy: 0 };
  private pointerGoal = { x: 0, y: 0 };
  private trauma = 0;
  private floor = 0;
  private fallClock: number | null = null;
  private fade: { shot: CameraShot; t: number; done: boolean } | null = null;
  reducedMotion = false;
  zen = false;
  /** 0..1 black overlay used instead of moves under reduced motion. */
  onFade: (opacity: number) => void = () => {};

  constructor(readonly camera: THREE.PerspectiveCamera) {}

  resize(w: number, h: number): void {
    this.w = w;
    this.h = h;
    this.aspect = w / h;
    this.camera.aspect = this.aspect;
  }

  private def(name: string): Frame {
    const [d, p] = SHOTS[name]!;
    const k = THREE.MathUtils.clamp((this.aspect - 0.8) / 0.6, 0, 1);
    const mix = (a: [number, number, number], b: [number, number, number]) => new THREE.Vector3(...a).lerp(new THREE.Vector3(...b), 1 - k);
    return { fov: THREE.MathUtils.lerp(p[0], d[0], k), pos: mix(d[1], p[1]), target: mix(d[2], p[2]) };
  }

  /** Where the given shot wants the camera `t` seconds after it began. */
  private frameAt(shot: CameraShot, t: number): Frame {
    const lerp = (a: Frame, b: Frame, k: number): Frame => ({
      fov: THREE.MathUtils.lerp(a.fov, b.fov, k), pos: a.pos.lerp(b.pos, k), target: a.target.lerp(b.target, k),
    });
    switch (shot) {
      case 'approach': return this.def('finalA');
      case 'final10': {
        const f = lerp(this.def('finalA'), this.def('finalB'), Math.min(1, t / 10));
        if (!this.reducedMotion && t < 10) {
          // 1.2u thrust on each second
          const s = t % 1;
          const push = 1.2 * Math.sin(Math.min(1, s / 0.35) * Math.PI) * (1 - s);
          f.pos.addScaledVector(f.target.clone().sub(f.pos).normalize(), push);
        }
        return f;
      }
      case 'celebrating': {
        const k = this.reducedMotion ? 0 : ((t / 40) % 2);
        return lerp(this.def('celebrating'), this.def('celebratingEnd'), ease(k > 1 ? 2 - k : k));
      }
      case 'countdown': {
        const f = this.def('countdown');
        if (!this.reducedMotion) f.pos.x += 5 * Math.sin((t / 40) * Math.PI * 2);
        return f;
      }
      case 'stage': return this.def('stage');
      case 'collapse': {
        const f = this.def('collapse');
        f.target.y = THREE.MathUtils.lerp(f.target.y, 22, ease(THREE.MathUtils.clamp(((this.fallClock ?? 0) - 2) / 3.5, 0, 1)));
        return f;
      }
      case 'aftermath': {
        if (t < 8) return this.def('aftermath');
        return lerp(this.def('aftermath'), this.frameAt('celebrating', t - 8), ease(Math.min(1, (t - 8) / 6)));
      }
      case 'rebuild': {
        const f = this.def('rebuild');
        const a = THREE.MathUtils.degToRad(14) * ease(Math.min(1, t / 4.2));
        f.pos.applyAxisAngle(new THREE.Vector3(0, 1, 0), a);
        return f;
      }
    }
  }

  cut(shot: CameraShot): void {
    this.shot = shot;
    this.clock = 0;
    this.move = null;
    this.cur = this.frameAt(shot, 0);
  }

  moveTo(shot: CameraShot, seconds = 3): void {
    if (shot === this.shot && !this.move) return;
    if (this.reducedMotion) {
      if (shot !== this.shot) this.fade = { shot, t: 0, done: false };
      return;
    }
    const from: Frame = { fov: this.cur.fov, pos: this.cur.pos.clone(), target: this.cur.target.clone() };
    this.shot = shot;
    this.clock = 0;
    let curve: THREE.CatmullRomCurve3 | null = null;
    const toFinal = shot === 'approach' || shot === 'final10';
    if (toFinal && from.pos.z > 40) {
      const via = OVER_STAGE.filter((p) => p.z < from.pos.z - 4);
      curve = new THREE.CatmullRomCurve3([from.pos.clone(), ...via, this.def('finalA').pos], false, 'centripetal');
    }
    this.move = { from, t: 0, dur: Math.max(0.01, seconds), curve };
  }

  /** Target height follows the fall, however early the camera got into position. */
  setFalling(on: boolean): void { this.fallClock = on ? 0 : null; }

  shake(trauma: number): void { this.trauma = Math.min(1, this.trauma + trauma); }
  setShakeFloor(t: number): void { this.floor = t; }
  setPointer(nx: number, ny: number): void { this.pointerGoal.x = nx; this.pointerGoal.y = ny; }
  setInsets(i: LocalEvents['ui:insets']): void {
    this.insetGoal.x = (i.right - i.left) / 2;
    this.insetGoal.y = (i.bottom - i.top) / 2;
  }

  update(ctx: FrameContext): void {
    const dt = Math.min(ctx.dt, 0.05);
    this.clock += ctx.dt;
    if (this.fallClock !== null) this.fallClock += ctx.dt;
    if (this.fade) {
      this.fade.t += ctx.dt;
      if (!this.fade.done && this.fade.t >= 0.2) { this.fade.done = true; this.cut(this.fade.shot); }
      this.onFade(Math.max(0, 1 - Math.abs(this.fade.t - 0.2) / 0.2));
      if (this.fade.t >= 0.4) { this.fade = null; this.onFade(0); }
    }
    // approach ends exactly where final10 begins, so only the live final shot uses its own clock
    const goal = this.frameAt(this.shot, this.clock);
    if (this.move) {
      this.move.t += ctx.dt;
      const k = Math.min(1, this.move.t / this.move.dur);
      const e = easeInOut(k);
      const m = this.move;
      if (m.curve) {
        m.curve.getPoint(e, this.cur.pos);
        // blend toward the moving goal so there is no seam at the end
        this.cur.pos.lerp(goal.pos, e ** 4);
      } else this.cur.pos.copy(m.from.pos).lerp(goal.pos, e);
      this.cur.target.copy(m.from.target).lerp(goal.target, e);
      this.cur.fov = THREE.MathUtils.lerp(m.from.fov, goal.fov, e);
      if (k >= 1) this.move = null;
    } else this.cur = goal;

    const spring = (s: { x: number; y: number; vx: number; vy: number }, g: { x: number; y: number }, omega: number) => {
      s.vx += (omega * omega * (g.x - s.x) - 2 * omega * s.vx) * dt;
      s.vy += (omega * omega * (g.y - s.y) - 2 * omega * s.vy) * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
    };
    spring(this.inset, this.insetGoal, 7.5);
    spring(this.pointer, this.reducedMotion ? { x: 0, y: 0 } : this.pointerGoal, 10);

    const cam = this.camera;
    cam.position.copy(this.cur.pos);
    cam.position.x += this.pointer.x * 2.4;
    cam.position.y += this.pointer.y * 1.2;
    if (this.zen && !this.reducedMotion) cam.position.x += Math.sin(ctx.time * 0.11) * 10;
    cam.fov = this.cur.fov;
    cam.lookAt(this.cur.target);

    this.trauma = Math.max(this.floor, this.trauma - 1.1 * ctx.dt);
    if (this.trauma > 0 && !this.reducedMotion) {
      const k = this.trauma * this.trauma;
      const n = (s: number) => Math.sin(ctx.time * 14 * 6.28 * 0.5 + s) * Math.sin(ctx.time * 14 * 2.3 + s * 3.1);
      cam.position.x += n(1) * 1.4 * k;
      cam.position.y += n(2) * 1.1 * k;
      cam.rotateZ(THREE.MathUtils.degToRad(n(3) * 1.2 * k));
    }
    cam.setViewOffset(this.w, this.h, this.inset.x, this.inset.y, this.w, this.h);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
  }
}
