import * as THREE from 'three';
import type { QualityTier, Vec3 } from '../core/types';
import type { FrameContext, SceneModule } from './types';

/** PMREM studio reflections, key and fill, and a fixed pool of four burst lights. */
export class Environment implements SceneModule {
  readonly root = new THREE.Group();
  private key = new THREE.DirectionalLight(0xdfe8ff, 0.9);
  private fill = new THREE.DirectionalLight(0xe8c97b, 0.7);
  private bursts: { light: THREE.PointLight; born: number; peak: number }[] = [];
  private head = 0;
  private now = 0;
  private envTarget: THREE.WebGLRenderTarget;
  private level = 1;
  private scene: THREE.Scene;

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene) {
    this.scene = scene;
    scene.fog = new THREE.FogExp2(0x0b0f1a, 0.0016);
    const studio = new THREE.Scene();
    studio.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), new THREE.MeshBasicMaterial({ color: 0x05070d, side: THREE.BackSide })));
    for (const [x, y, z, w, h, c, i] of [
      [-30, 12, 10, 6, 40, 0xcfd8e6, 5], [30, 8, 14, 5, 36, 0xe8c97b, 4],
      [0, 4, 38, 60, 3, 0xe8c97b, 2.2], [0, 38, 0, 30, 30, 0x8fa3c4, 0.7],
    ] as const) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(i), side: THREE.DoubleSide }));
      m.position.set(x, y, z);
      m.lookAt(0, 0, 0);
      studio.add(m);
    }
    const pmrem = new THREE.PMREMGenerator(renderer);
    this.envTarget = pmrem.fromScene(studio, 0.03);
    scene.environment = this.envTarget.texture;
    scene.environmentIntensity = 0.44;
    pmrem.dispose();
    this.key.position.set(-60, 80, 90);
    this.fill.position.set(70, 20, 50);
    this.root.add(this.key, this.fill);
    for (let i = 0; i < 4; i++) {
      const light = new THREE.PointLight(0xffffff, 0, 280, 1.4);
      this.root.add(light);
      this.bursts.push({ light, born: -10, peak: 0 });
    }
  }

  burst(at: Vec3, rgb: [number, number, number], power: number): void {
    const b = this.bursts[this.head++ % 4]!;
    b.light.position.set(...at);
    const top = Math.max(...rgb, 1e-3);
    b.light.color.setRGB(rgb[0] / top, rgb[1] / top, rgb[2] / top);
    b.born = this.now;
    b.peak = power;
  }

  update(ctx: FrameContext): void {
    this.now = ctx.time;
    this.level += ((ctx.phase === 'final10' ? 0.4 : 1) - this.level) * Math.min(1, ctx.dt * 2);
    // the cool key and studio softbox strike the right tower's inner edge: hold both well down
    // while the numeral has the stage
    const calm = (1 - this.level) / 0.6;
    this.key.intensity = 0.9 - 0.78 * calm;
    this.fill.intensity = 0.7 * this.level + 0.1 * calm;
    this.scene.environmentIntensity = 0.44 - 0.23 * calm;
    for (const b of this.bursts) b.light.intensity = b.peak * Math.max(0, 1 - (ctx.time - b.born) / 1.3) ** 2;
  }
  setQuality(_t: QualityTier): void {}
  dispose(): void { this.envTarget.dispose(); }
}
