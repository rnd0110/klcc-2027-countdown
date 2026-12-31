import * as THREE from 'three';
import type { Vec3 } from '../../core/types';

const LIFE = 0.7;

export class Shockwaves {
  readonly root = new THREE.Group();
  private pool: { mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>; born: number }[] = [];
  private head = 0;

  constructor() {
    const geo = new THREE.PlaneGeometry(2, 2);
    for (let i = 0; i < 12; i++) {
      const mat = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        uniforms: { uA: { value: 0 } },
        vertexShader: `varying vec2 vUv;void main(){vUv=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
        fragmentShader: `uniform float uA;varying vec2 vUv;void main(){float d=length(vUv);float r=smoothstep(.78,.92,d)*(1.-smoothstep(.92,1.,d));gl_FragColor=vec4(vec3(1.,.82,.52)*r*uA,1.);}`,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      this.root.add(mesh);
      this.pool.push({ mesh, born: -10 });
    }
  }

  spawn(p: Vec3, time: number): void {
    const s = this.pool[this.head++ % this.pool.length]!;
    s.mesh.position.set(...p);
    s.born = time;
  }

  update(time: number, camera: THREE.Camera): void {
    for (const s of this.pool) {
      const n = (time - s.born) / LIFE;
      s.mesh.visible = n >= 0 && n < 1;
      if (!s.mesh.visible) continue;
      s.mesh.scale.setScalar(22 * (1 - (1 - n) ** 3) + 0.01);
      s.mesh.quaternion.copy(camera.quaternion);
      s.mesh.material.uniforms.uA!.value = 0.25 * (1 - n);
    }
  }

  clear(): void { for (const s of this.pool) s.born = -10; }
}
