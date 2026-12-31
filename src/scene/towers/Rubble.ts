import * as THREE from 'three';
import type { QualityTier } from '../../core/types';
import { mulberry32, range } from '../../core/rng';
import { disposeTree, type FrameContext, type SceneModule } from '../types';
import { loft, TIERS, TOWER_X } from './towerGeometry';

const SLABS = 160;
const EMBERS = 30;

/** What is left standing on the plaza. */
export class Rubble implements SceneModule {
  readonly root = new THREE.Group();
  private embers: THREE.InstancedMesh;
  private emberPos: THREE.Vector3[] = [];
  private dummy = new THREE.Object3D();

  constructor() {
    const r = mulberry32(2027);
    const steel = new THREE.MeshStandardMaterial({ color: 0x59616f, metalness: 0.8, roughness: 0.55 });
    const slabs = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), steel, SLABS);
    const d = this.dummy;
    for (let i = 0; i < SLABS; i++) {
      const side = i % 2 ? 1 : -1;
      const rad = Math.pow(r(), 0.7) * 11;
      const a = r() * Math.PI * 2;
      d.position.set(side * TOWER_X + Math.cos(a) * rad * 1.3, 2.4 + Math.max(0, range(r, 0, 3.2) * (1 - rad / 11)), Math.sin(a) * rad * 0.65);
      d.rotation.set(range(r, -0.7, 0.7), r() * 6.28, range(r, -0.7, 0.7));
      d.scale.set(range(r, 0.6, 3.4), range(r, 0.15, 0.6), range(r, 0.5, 2.2));
      d.updateMatrix();
      slabs.setMatrixAt(i, d.matrix);
    }
    this.root.add(slabs);
    for (const side of [-1, 1]) {
      const stump = new THREE.Mesh(loft(TIERS[0]![2], TIERS[0]![2] - 0.25, 0, 7, () => range(r, -3.4, 1.6)), steel);
      stump.position.x = side * TOWER_X;
      this.root.add(stump);
    }
    const spire = new THREE.Group();
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.8, 16, 10), steel);
    mast.position.y = 8;
    spire.add(mast);
    spire.position.set(-TOWER_X - 5, 2.4, 4);
    spire.rotation.z = 1.05;
    this.root.add(spire);
    this.embers = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.22, 6, 5), new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 1.2, 0.2) }), EMBERS);
    for (let i = 0; i < EMBERS; i++) {
      this.emberPos.push(new THREE.Vector3((i % 2 ? 1 : -1) * TOWER_X + range(r, -7, 7), range(r, 2.6, 4.4), range(r, -2, 6)));
    }
    this.embers.frustumCulled = false;
    this.root.add(this.embers);
    this.root.visible = false;
  }

  /** 1 = whole, 0 = dissolved (rebuild). */
  dissolve = 1;

  update(ctx: FrameContext): void {
    if (!this.root.visible) return;
    this.root.scale.y = Math.max(0.001, this.dissolve);
    const d = this.dummy;
    d.rotation.set(0, 0, 0);
    this.emberPos.forEach((p, i) => {
      d.position.set(p.x, p.y + (1 - this.dissolve) * (8 + (i % 5) * 3), p.z);
      d.scale.setScalar((0.55 + 0.45 * Math.sin(ctx.time * (1.3 + (i % 7) * 0.25) + i)) * Math.min(1, this.dissolve * 3));
      d.updateMatrix();
      this.embers.setMatrixAt(i, d.matrix);
    });
    this.embers.instanceMatrix.needsUpdate = true;
  }
  setQuality(_t: QualityTier): void {}
  dispose(): void { disposeTree(this.root); }
}
