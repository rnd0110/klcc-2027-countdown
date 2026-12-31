import * as THREE from 'three';
import type { QualityTier } from '../../core/types';
import { mulberry32, range } from '../../core/rng';
import { disposeTree, type FrameContext, type SceneModule } from '../types';

export class Sky implements SceneModule {
  readonly root = new THREE.Group();
  private mat: THREE.ShaderMaterial;
  private stars: THREE.ShaderMaterial;

  constructor() {
    this.mat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { uFlash: { value: 0 }, uTint: { value: new THREE.Color(1, 0.8, 0.5) } },
      vertexShader: `varying vec3 d;void main(){d=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec3 d;uniform float uFlash;uniform vec3 uTint;void main(){float h=clamp(d.y,0.,1.);vec3 c=mix(vec3(.013,.013,.019),vec3(.006,.009,.020),smoothstep(0.,.30,h));c=mix(c,vec3(.0015,.002,.005),smoothstep(.25,.9,h));c+=vec3(.050,.031,.012)*exp(-h*22.);c+=uTint*uFlash*(.035+.05*exp(-h*3.));gl_FragColor=vec4(c,1.);}`,
    });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(600, 48, 24), this.mat);
    dome.renderOrder = -2;
    const r = mulberry32(600);
    const pos: number[] = [];
    const phase: number[] = [];
    while (phase.length < 270) {
      const a = r() * Math.PI * 2;
      const y = r();
      const q = Math.sqrt(1 - y * y);
      const R = 560;
      if (y * R < 60) continue;
      pos.push(Math.cos(a) * q * R, y * R, Math.sin(a) * q * R);
      phase.push(range(r, 0, 6.28));
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('aPhase', new THREE.Float32BufferAttribute(phase, 1));
    this.stars = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uPx: { value: 1 }, uDim: { value: 0 } },
      vertexShader: `attribute float aPhase;uniform float uTime,uPx,uDim;varying float vA;void main(){
        float size=.4+fract(aPhase*3.7);
        vA=(.34+.14*sin(uTime*(.6+fract(aPhase)*1.2)+aPhase*7.))*min(1.,size)*(1.-.75*uDim);
        // the horizon haze swallows the low ones
        vA*=smoothstep(.1,.38,normalize(position).y);
        gl_PointSize=max(1.,size*uPx);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying float vA;void main(){gl_FragColor=vec4(vec3(.8,.85,1.)*vA,1.);}`,
    });
    this.root.add(dome, new THREE.Points(geo, this.stars));
  }

  flash(amount: number, tint?: [number, number, number]): void {
    const u = this.mat.uniforms;
    u.uFlash!.value = Math.min(1, Math.max(u.uFlash!.value, amount));
    if (tint) (u.uTint!.value as THREE.Color).setRGB(tint[0] / 2.8, tint[1] / 2.8, tint[2] / 2.8);
  }

  private glare = 0;
  setPixelRatio(p: number): void { this.stars.uniforms.uPx!.value = p; }

  update(ctx: FrameContext): void {
    const u = this.mat.uniforms.uFlash!;
    this.glare = Math.max(Math.min(1, u.value * 4), this.glare - ctx.dt * 1.2);
    this.stars.uniforms.uDim!.value = this.glare;
    u.value = Math.max(0, u.value - ctx.dt * 4);
    this.stars.uniforms.uTime!.value = ctx.time;
  }
  setQuality(_t: QualityTier): void {}
  dispose(): void { disposeTree(this.root); }
}
