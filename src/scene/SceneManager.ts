import * as THREE from 'three';
import { CSS3DObject, CSS3DRenderer } from 'three/addons/renderers/CSS3DRenderer.js';
import type { FrameContext, SceneModule } from './types';

/** Renderer, scene, camera and the single animation loop. */
export class SceneManager {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(36, 1, 0.5, 1500);
  readonly renderer: THREE.WebGLRenderer;
  private modules: SceneModule[] = [];
  private timer = new THREE.Timer();
  private css: { renderer: CSS3DRenderer; scene: THREE.Scene } | null = null;
  private size = { w: 1, h: 1 };
  lost = false;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1;
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; });
  }

  /**
   * Places a DOM element in the 3D world on a layer over the canvas. The element is attached on
   * the first render and must never be hidden with display:none or re-parented afterwards.
   */
  mountElement(el: HTMLElement, position: THREE.Vector3Tuple, scale: number, rotationY = 0): THREE.Object3D {
    if (!this.css) {
      const renderer = new CSS3DRenderer();
      renderer.domElement.id = 'css3d';
      renderer.setSize(this.size.w, this.size.h);
      this.renderer.domElement.after(renderer.domElement);
      this.css = { renderer, scene: new THREE.Scene() };
    }
    const pointer = el.style.pointerEvents;
    const obj = new CSS3DObject(el);
    el.style.pointerEvents = pointer;
    obj.position.set(...position);
    obj.scale.setScalar(scale);
    obj.rotation.y = rotationY;
    this.css.scene.add(obj);
    this.css.renderer.render(this.css.scene, this.camera);
    return obj;
  }

  /** Call after the camera has moved for this frame. */
  renderElements(): void { this.css?.renderer.render(this.css.scene, this.camera); }

  add(m: SceneModule): void {
    this.modules.push(m);
    this.scene.add(m.root);
  }

  /** `frame` supplies everything but time; render happens inside it. */
  start(frame: (time: number, dt: number, rawMs: number) => void): void {
    this.renderer.setAnimationLoop((stamp) => {
      this.timer.update(stamp);
      const raw = this.timer.getDelta();
      frame(performance.now() / 1000, Math.min(raw, 0.1), raw * 1000);
    });
  }

  updateModules(ctx: FrameContext): void { for (const m of this.modules) m.update(ctx); }
  setQuality(t: FrameContext['tier']): void { for (const m of this.modules) m.setQuality(t); }

  resize(w: number, h: number, ratio: number): void {
    this.size = { w, h };
    this.css?.renderer.setSize(w, h);
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
  }
}
