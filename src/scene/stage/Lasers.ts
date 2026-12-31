import * as THREE from 'three';
import type { QualityTier } from '../../core/types';
import type { FrameContext } from '../types';
import { FASCIA } from './layout';
import { STREAK_GLSL } from './streak';

/** Fans along the upper truss, centre first so a lower tier stays symmetric. */
const HUBS = [0, -9, 9, -17, 17];
const RAYS = 9;
const FANS: Record<QualityTier, number> = { high: 5, medium: 5, low: 3 };
const LENGTH = 110;

/** Razor-thin additive laser fans, out only for drops and the climax. */
export class Lasers {
  readonly root = new THREE.Group();
  private geo = new THREE.InstancedBufferGeometry();
  private dir: THREE.InstancedBufferAttribute;
  private colour: THREE.InstancedBufferAttribute;
  private level = 0;
  private sweep = 0;

  constructor() {
    const n = HUBS.length * RAYS;
    this.geo.setAttribute('position', new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 0, 1, 0, 1, 1, 0], 3));
    this.geo.setIndex([0, 1, 2, 2, 1, 3]);
    const from = new Float32Array(n * 3);
    HUBS.forEach((x, f) => {
      for (let i = 0; i < RAYS; i++) from.set([x, FASCIA.y + FASCIA.h / 2 + 0.15, FASCIA.z], (f * RAYS + i) * 3);
    });
    this.geo.setAttribute('aFrom', new THREE.InstancedBufferAttribute(from, 3));
    this.dir = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.colour = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute('aDir', this.dir);
    this.geo.setAttribute('aCol', this.colour);
    this.geo.instanceCount = n;
    const mesh = new THREE.Mesh(this.geo, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      vertexShader: `attribute vec3 aFrom,aDir;attribute vec4 aCol;varying vec4 vC;varying vec2 vQ;${STREAK_GLSL}
        void main(){vC=aCol;vQ=position.xy;gl_Position=aCol.a<=0.?vec4(2.,2.,2.,1.):streak(aFrom,aFrom+aDir*${LENGTH}.,2.4);}`,
      fragmentShader: `varying vec4 vC;varying vec2 vQ;void main(){float core=exp(-vQ.y*vQ.y*7.);float along=pow(1.-vQ.x,.8);gl_FragColor=vec4(vC.rgb*core*along*vC.a,1.);}`,
    }));
    mesh.frustumCulled = false;
    mesh.layers.set(1);
    this.root.add(mesh);
    this.root.visible = false;
  }

  update(ctx: FrameContext, pair: readonly [THREE.Color, THREE.Color], hot: boolean): void {
    const on = hot && !ctx.reducedMotion;
    this.level += ((on ? 1 : 0) - this.level) * Math.min(1, ctx.dt * 3);
    this.root.visible = this.level > 0.01;
    if (!this.root.visible) return;
    this.sweep += ctx.dt * (0.7 + 1.8 * ctx.mid);
    HUBS.forEach((x, f) => {
      const c = pair[f % 2]!;
      // fans breathe open on the kick and scissor against their neighbours
      const spread = 0.55 + 0.45 * Math.sin(this.sweep * 0.8 + f) + 0.35 * ctx.bass;
      const lean = (x / 17) * 0.45 + 0.4 * Math.sin(this.sweep * 0.6 + f * 1.9) * (x < 0 ? -1 : 1);
      // fans take turns, and all open together on the drop
      const turn = ctx.bass > 0.6 || (Math.floor(this.sweep / 1.5) + Math.abs(f)) % 3 !== 0 ? 1 : 0.15;
      for (let i = 0; i < RAYS; i++) {
        const n = f * RAYS + i;
        const a = lean + (i / (RAYS - 1) - 0.5) * 1.5 * spread;
        const tip = -0.25 + 0.3 * Math.sin(this.sweep * 0.45 + f);
        const k = Math.hypot(1, tip);
        this.dir.setXYZ(n, Math.sin(a) / k, Math.cos(a) / k, tip / k);
        this.colour.setXYZW(n, c.r, c.g, c.b, this.level * turn * (0.24 + 0.45 * ctx.bass + 0.2 * ctx.high));
      }
    });
    this.dir.needsUpdate = true;
    this.colour.needsUpdate = true;
  }

  setQuality(t: QualityTier): void { this.geo.instanceCount = FANS[t] * RAYS; }
}
