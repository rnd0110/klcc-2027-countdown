import * as THREE from 'three';
import type { Vec3 } from '../core/types';
import type { LandmarkId } from './world/Skyline';

export interface PointerDeps {
  camera: THREE.PerspectiveCamera;
  proxies: readonly THREE.Mesh[];
  canHitTower: () => boolean;
  fire(target: Vec3, hitsTower: boolean, screen: { x: number; y: number }): void;
  parallax(nx: number, ny: number): void;
  landmarks: readonly THREE.Mesh[];
  fireLandmark(id: LandmarkId): void;
}

const REPEAT_MS = 160;

/** Tap or drag on the sky or the towers. */
export class PointerInput {
  private ray = new THREE.Raycaster();
  private plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 25);
  private held: { id: number; x: number; y: number; next: number } | null = null;

  constructor(private canvas: HTMLCanvasElement, private deps: PointerDeps) {
    canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      canvas.setPointerCapture(e.pointerId);
      this.held = { id: e.pointerId, x: e.clientX, y: e.clientY, next: performance.now() + REPEAT_MS };
      this.shoot(e.clientX, e.clientY);
    });
    window.addEventListener('pointermove', (e) => {
      if (this.held?.id === e.pointerId) { this.held.x = e.clientX; this.held.y = e.clientY; }
      if (e.pointerType === 'mouse') deps.parallax((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2);
    });
    const up = (e: PointerEvent) => { if (this.held?.id === e.pointerId) this.held = null; };
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('lostpointercapture', up);
  }

  private shoot(x: number, y: number): void {
    const rect = this.canvas.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2(((x - rect.left) / rect.width) * 2 - 1, 1 - ((y - rect.top) / rect.height) * 2), this.deps.camera);
    if (this.deps.canHitTower()) {
      const hit = this.ray.intersectObjects([...this.deps.proxies], false)[0];
      if (hit) {
        this.deps.fire([hit.point.x, hit.point.y, hit.point.z], true, { x, y });
        return;
      }
    }
    const mark = this.ray.intersectObjects([...this.deps.landmarks], false)[0];
    if (mark) {
      this.deps.fireLandmark(mark.object.userData.id as LandmarkId);
      return;
    }
    const p = this.ray.ray.intersectPlane(this.plane, new THREE.Vector3());
    if (!p) return;
    this.deps.fire([THREE.MathUtils.clamp(p.x, -80, 80), THREE.MathUtils.clamp(p.y, 45, 112), -25], false, { x, y });
  }

  update(): void {
    const h = this.held;
    if (!h || performance.now() < h.next) return;
    h.next = performance.now() + REPEAT_MS;
    this.shoot(h.x, h.y);
  }
}
