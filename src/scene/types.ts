import type * as THREE from 'three';
import type { Phase, QualityTier, Vec3, ShellType, PaletteId } from '../core/types';

export interface FrameContext { time: number; dt: number; phase: Phase; beat: number; bass: number; mid: number; high: number; tier: QualityTier; reducedMotion: boolean }
export interface SceneModule {
  readonly root: THREE.Object3D;
  update(ctx: FrameContext): void;
  setQuality(t: QualityTier): void;
  dispose(): void;
}
export interface ShellSpec {
  type: ShellType; palette: PaletteId; target: Vec3; seed: number; mega: boolean; hitsTower: boolean; from?: Vec3;
  /** A background barrage shell: no smoke, sky flash or sound of its own. */
  quiet?: boolean;
}
export interface EmitterSpec {
  origin: Vec3; dir: Vec3; spread: number; speed: [number, number]; count: number;
  life: [number, number]; drag: number; gravity: number; palette: PaletteId; size: number; trail: number;
}

/** Releases every geometry and material under a root. */
export function disposeTree(root: THREE.Object3D): void {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    m.geometry?.dispose();
    for (const mat of Array.isArray(m.material) ? m.material : [m.material]) mat?.dispose();
  });
}
