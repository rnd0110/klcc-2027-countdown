import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import type { QualityTier } from '../core/types';
import { TIER } from './QualityManager';

/** RenderPass → bloom (threshold 1.0, linear HDR) → OutputPass. */
export class PostFX {
  private composer!: EffectComposer;
  private bloom!: UnrealBloomPass;
  private w = 1;
  private h = 1;
  private ratio = 1;
  private tier: QualityTier;

  constructor(private renderer: THREE.WebGLRenderer, private scene: THREE.Scene, private camera: THREE.Camera, tier: QualityTier) {
    this.tier = tier;
    this.build();
  }

  private build(): void {
    this.composer?.dispose();
    this.bloom?.dispose();
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: TIER[this.tier].samples });
    this.composer = new EffectComposer(this.renderer, target);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.36, 0.55, 1.0);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.setSize(this.w, this.h, this.ratio);
  }

  setSize(w: number, h: number, ratio: number): void {
    this.w = w;
    this.h = h;
    this.ratio = ratio;
    this.composer.setPixelRatio(ratio);
    this.composer.setSize(w, h);
    // UnrealBloomPass halves whatever it is given
    const div = this.tier === 'low' ? 2 : 1;
    this.bloom.setSize((w * ratio) / div, (h * ratio) / div);
  }

  setStrength(target: number, dt: number): void { this.bloom.strength += (target - this.bloom.strength) * Math.min(1, dt * 3); }
  setQuality(t: QualityTier): void { if (t !== this.tier) { this.tier = t; this.build(); } }
  render(): void { this.composer.render(); }
}
