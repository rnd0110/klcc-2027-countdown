import * as THREE from 'three';
import type { Vec3 } from '../../core/types';
import type { RGB } from './palettes';

const LIFE = 0.42;

/** The brief soft flash at the heart of an aerial burst. */
export class Flashes {
  readonly root = new THREE.Group();
  private pool: { mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>; born: number; size: number; gain: number }[] = [];
  private head = 0;

  constructor() {
    const geo = new THREE.PlaneGeometry(2, 2);
    for (let i = 0; i < 10; i++) {
      const mat = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        uniforms: { uA: { value: 0 }, uHot: { value: 1 }, uC: { value: new THREE.Color() } },
        vertexShader: `varying vec2 vUv;void main(){vUv=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
        fragmentShader: `uniform float uA,uHot;uniform vec3 uC;varying vec2 vUv;void main(){float r2=dot(vUv,vUv);if(r2>1.)discard;float core=exp(-r2*38.),halo=exp(-r2*5.)-.0067;vec3 cc=mix(uC*.55,vec3(1.7,1.5,1.15),uHot);gl_FragColor=vec4((cc*core+uC*halo*.18)*uA,1.);}`,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      mesh.renderOrder = 3;
      this.root.add(mesh);
      this.pool.push({ mesh, born: -10, size: 30, gain: 1 });
    }
  }

  spawn(p: Vec3, colour: RGB, size: number, time: number): void {
    // at most two full-strength flashes at once; the rest only glimmer
    const full = this.pool.filter((f) => f.gain === 1 && time - f.born < LIFE).length;
    const s = this.pool[this.head++ % this.pool.length]!;
    s.mesh.position.set(...p);
    (s.mesh.material.uniforms.uC!.value as THREE.Color).setRGB(...colour);
    s.born = time;
    s.size = size;
    s.gain = full < 2 ? 1 : 0.3;
  }

  update(time: number, camera: THREE.Camera): void {
    for (const s of this.pool) {
      const n = (time - s.born) / LIFE;
      s.mesh.visible = n >= 0 && n < 1;
      if (!s.mesh.visible) continue;
      s.mesh.scale.setScalar(s.size * (0.55 + 0.45 * Math.sqrt(n)));
      s.mesh.quaternion.copy(camera.quaternion);
      s.mesh.material.uniforms.uA!.value = (1 - n) ** 2.4 * s.gain;
      // white-hot for about 75ms, then the shell's own colour
      s.mesh.material.uniforms.uHot!.value = 1 - THREE.MathUtils.smoothstep(time - s.born, 0.06, 0.09);
    }
  }

  clear(): void { for (const s of this.pool) s.born = -10; }
}
