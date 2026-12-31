import * as THREE from 'three';
import type { QualityTier } from '../../core/types';
import { mulberry32 } from '../../core/rng';
import { disposeTree, type FrameContext, type SceneModule } from '../types';

const JETS = 24;
const DROPS = 60;

/** Lake Symphony: 24 jets on an arc in front of the plaza. */
export class Fountains implements SceneModule {
  readonly root: THREE.Points;
  private mat: THREE.ShaderMaterial;
  private heights = new Array<number>(JETS).fill(0);
  private swellAt = 8;

  constructor() {
    const r = mulberry32(22);
    const pos: number[] = [];
    const data: number[] = [];
    for (let j = 0; j < JETS; j++) {
      const u = j / (JETS - 1) - 0.5;
      const x = u * 44;
      const z = 22 - u * u * 24;
      for (let i = 0; i < DROPS; i++) {
        pos.push(x, -0.3, z);
        data.push(j, i / DROPS, r() - 0.5, r() - 0.5);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('aD', new THREE.Float32BufferAttribute(data, 4));
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uH: { value: this.heights }, uPx: { value: 1 } },
      vertexShader: `attribute vec4 aD;uniform float uTime,uPx,uH[${JETS}];varying float vA;
        void main(){int j=int(aD.x);float H=uH[j];float p=fract(uTime*.9+aD.y);
        vec3 q=position;q.y+=H*4.*p*(1.-p);q.x+=aD.z*p*1.4;q.z+=aD.w*p*1.4;
        vec4 mv=modelViewMatrix*vec4(q,1.);gl_Position=projectionMatrix*mv;
        gl_PointSize=uPx*(1.6+p*1.6)*150./-mv.z;vA=step(.2,H)*(1.-p*.6)*.5;}`,
      fragmentShader: `varying float vA;void main(){float d=length(gl_PointCoord-.5);if(d>.5)discard;gl_FragColor=vec4(vec3(.62,.66,.78)*vA*(1.-d*2.),1.);}`,
    });
    this.root = new THREE.Points(geo, this.mat);
    this.root.frustumCulled = false;
  }

  setPixelRatio(p: number): void { this.mat.uniforms.uPx!.value = p; }

  update(ctx: FrameContext): void {
    this.mat.uniforms.uTime!.value = ctx.time % 3600;
    const idle = ctx.phase === 'countdown';
    if (idle && ctx.time > this.swellAt + 6) this.swellAt = ctx.time + 30;
    const swell = Math.max(0, Math.sin(((ctx.time - this.swellAt) / 6) * Math.PI)) * (ctx.time >= this.swellAt ? 1 : 0);
    for (let j = 0; j < JETS; j++) {
      const target = idle ? (j % 4 === 1 ? swell * 4 : 0) : 2 + 5 * ctx.beat * (0.6 + 0.4 * Math.sin(ctx.time * 1.7 + j * 0.8));
      this.heights[j] = this.heights[j]! + (target - this.heights[j]!) * Math.min(1, ctx.dt * 6);
    }
  }
  setQuality(_t: QualityTier): void {}
  dispose(): void { disposeTree(this.root); }
}
