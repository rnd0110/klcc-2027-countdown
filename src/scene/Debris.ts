import * as THREE from 'three';
import type { QualityTier, Vec3 } from '../core/types';
import { range, type Rng } from '../core/rng';
import type { FrameContext, SceneModule } from './types';

const CAP = 640;
const G = 16;

interface Chunk { born: number; p: Vec3; v: Vec3; spin: Vec3; size: number; life: number }

/** Tumbling steel shards on analytic paths with one bounce. */
export class Debris implements SceneModule {
  readonly root: THREE.InstancedMesh;
  private chunks: (Chunk | null)[] = new Array(CAP).fill(null);
  private head = 0;
  private now = 0;
  private active = 0;
  private dummy = new THREE.Object3D();

  constructor() {
    const mat = new THREE.MeshStandardMaterial({ color: 0x8d97a8, metalness: 0.85, roughness: 0.4 });
    this.root = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.35, 0.7), mat, CAP);
    this.root.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.root.frustumCulled = false;
    this.clear();
  }

  spawn(c: Omit<Chunk, 'born'> & { delay?: number }): void {
    const i = this.head++ % CAP;
    if (!this.chunks[i]) this.active++;
    this.chunks[i] = { ...c, born: this.now + (c.delay ?? 0) };
  }

  scatter(r: Rng, p: Vec3, n: number, speed: number, delay = 0): void {
    for (let i = 0; i < n; i++) {
      this.spawn({
        p: [p[0] + range(r, -1.5, 1.5), p[1] + range(r, -1, 1), p[2] + range(r, -1.5, 1.5)],
        v: [range(r, -speed, speed), range(r, -speed * 0.3, speed), range(r, -speed, speed) * 0.7],
        spin: [range(r, -8, 8), range(r, -8, 8), range(r, -8, 8)],
        size: range(r, 0.25, 1), life: range(r, 3.5, 6), delay,
      });
    }
  }

  clear(): void {
    this.chunks.fill(null);
    this.active = 0;
    this.head = 0;
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < CAP; i++) this.root.setMatrixAt(i, zero);
    this.root.instanceMatrix.needsUpdate = true;
    this.root.visible = false;
  }

  update(ctx: FrameContext): void {
    this.now = ctx.time;
    this.root.visible = this.active > 0;
    if (!this.active) return;
    const d = this.dummy;
    for (let i = 0; i < CAP; i++) {
      const c = this.chunks[i];
      if (!c) continue;
      const t = ctx.time - c.born;
      if (t >= c.life) { this.chunks[i] = null; this.active--; }
      let y = 0;
      let rest = t;
      let s = 0;
      if (t >= 0 && t < c.life) {
        const hit = (c.v[1] + Math.sqrt(c.v[1] ** 2 + 2 * G * Math.max(0, c.p[1]))) / G;
        if (t <= hit) y = c.p[1] + c.v[1] * t - 0.5 * G * t * t;
        else {
          const vb = (G * hit - c.v[1]) * 0.28;
          const u = t - hit;
          y = Math.max(0, vb * u - 0.5 * G * u * u);
          rest = hit + Math.min(u, (2 * vb) / G) * 0.4;
        }
        s = c.size * Math.min(1, (c.life - t) * 2);
      }
      d.position.set(c.p[0] + c.v[0] * rest, y, c.p[2] + c.v[2] * rest);
      d.rotation.set(c.spin[0] * rest, c.spin[1] * rest, c.spin[2] * rest);
      d.scale.setScalar(s);
      d.updateMatrix();
      this.root.setMatrixAt(i, d.matrix);
    }
    this.root.instanceMatrix.needsUpdate = true;
  }
  setQuality(_t: QualityTier): void {}
  dispose(): void { this.root.geometry.dispose(); (this.root.material as THREE.Material).dispose(); }
}
