import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

type P = [number, number];
const DECK_Y = 0.7;

const disc = (x: number, y: number, r: number) => new THREE.CircleGeometry(r, 20).translate(x, y, 0);
/** A round-ended limb from a to b. */
function limb(a: P, b: P, ra: number, rb = ra): THREE.BufferGeometry[] {
  const q = Math.atan2(b[1] - a[1], b[0] - a[0]) + Math.PI / 2;
  const [c, s] = [Math.cos(q), Math.sin(q)];
  return [poly([[a[0] + c * ra, a[1] + s * ra], [a[0] - c * ra, a[1] - s * ra], [b[0] - c * rb, b[1] - s * rb], [b[0] + c * rb, b[1] + s * rb]]), disc(a[0], a[1], ra), disc(b[0], b[1], rb)];
}
function poly(points: P[]): THREE.BufferGeometry {
  return new THREE.ShapeGeometry(new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y))));
}

function singer(): THREE.BufferGeometry[] {
  return [
    disc(0.02, 2.42, 0.23), ...limb([0.02, 2.24], [0, 2.02], 0.09),
    poly([[-0.4, 2.04], [0.38, 2.06], [0.2, 1.22], [-0.22, 1.22]]),
    ...limb([-0.13, 1.28], [-0.3, 0.68], 0.16, 0.11), ...limb([-0.3, 0.68], [-0.36, 0.06], 0.11, 0.08),
    ...limb([0.13, 1.28], [0.22, 0.66], 0.16, 0.11), ...limb([0.22, 0.66], [0.2, 0.06], 0.11, 0.08),
    // one hand on the mic, the other thrown out to the crowd
    ...limb([0.32, 1.96], [0.56, 1.62], 0.1, 0.08), ...limb([0.56, 1.62], [0.34, 2.14], 0.08, 0.06),
    ...limb([-0.34, 1.96], [-0.78, 2.14], 0.1, 0.08), ...limb([-0.78, 2.14], [-1.0, 2.62], 0.08, 0.06),
    disc(0.29, 2.24, 0.08), ...limb([0.32, 2.18], [0.52, 0.05], 0.028), ...limb([0.3, 0.03], [0.74, 0.03], 0.035),
  ];
}

function guitarist(): THREE.BufferGeometry[] {
  return [
    disc(-0.14, 2.3, 0.23), ...limb([-0.12, 2.12], [-0.06, 1.94], 0.09),
    poly([[-0.44, 1.98], [0.3, 1.92], [0.24, 1.14], [-0.2, 1.14]]),
    ...limb([-0.1, 1.2], [-0.48, 0.66], 0.16, 0.11), ...limb([-0.48, 0.66], [-0.66, 0.06], 0.11, 0.08),
    ...limb([0.14, 1.2], [0.46, 0.7], 0.16, 0.11), ...limb([0.46, 0.7], [0.56, 0.06], 0.11, 0.08),
    disc(-0.12, 1.22, 0.34), disc(0.14, 1.38, 0.25), ...limb([0.2, 1.42], [1.02, 1.98], 0.055), ...limb([1.0, 1.97], [1.16, 2.08], 0.09),
    ...limb([-0.36, 1.86], [-0.58, 1.46], 0.1, 0.08), ...limb([-0.58, 1.46], [-0.14, 1.22], 0.08, 0.06),
    ...limb([0.24, 1.84], [0.62, 1.46], 0.1, 0.08), ...limb([0.62, 1.46], [0.76, 1.8], 0.08, 0.06),
  ];
}

function dj(): THREE.BufferGeometry[] {
  return [
    disc(0, 2.34, 0.24), disc(-0.24, 2.34, 0.1), disc(0.24, 2.34, 0.1),
    ...Array.from({ length: 8 }, (_, i) => {
      const at = (k: number): P => [Math.cos((k / 8) * Math.PI) * 0.29, 2.36 + Math.sin((k / 8) * Math.PI) * 0.29];
      return limb(at(i), at(i + 1), 0.035);
    }).flat(),
    ...limb([0, 2.14], [0, 1.98], 0.1),
    poly([[-0.52, 2.0], [0.52, 2.0], [0.3, 1.0], [-0.3, 1.0]]),
    ...limb([-0.46, 1.9], [-0.76, 1.44], 0.12, 0.09), ...limb([-0.76, 1.44], [-0.42, 1.2], 0.09, 0.07),
    ...limb([0.46, 1.9], [0.86, 2.18], 0.12, 0.09), ...limb([0.86, 2.18], [0.92, 2.78], 0.09, 0.07),
  ];
}

const uvPlane = (w: number, h: number, material: THREE.Material) => new THREE.Mesh(new THREE.PlaneGeometry(w, h), material);

/** Soft stage haze lit from behind. */
function haze(): THREE.Mesh {
  return uvPlane(4.6, 4.4, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `varying vec2 vUv;void main(){vUv=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `varying vec2 vUv;void main(){float r2=dot(vUv,vUv);float a=max(0.,exp(-r2*3.6)-.0273);gl_FragColor=vec4(vec3(.34,.2,.08)*a,1.);}`,
  }));
}

/** Singer, guitarist and DJ as solid near-black silhouettes against warm haze. */
export function buildPerformers(): THREE.Group[] {
  const dark = new THREE.MeshBasicMaterial({ color: 0x07080c, side: THREE.DoubleSide });
  const rim = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.5, 0.3, 0.11), side: THREE.DoubleSide });
  return ([[0, singer()], [-7.5, guitarist()], [7.5, dj()]] as const).map(([x, parts]) => {
    const flat = parts.map((p) => {
      const g = p.index ? p.toNonIndexed() : p;
      if (g !== p) p.dispose();
      return g;
    });
    const shape = mergeGeometries(flat);
    flat.forEach((p) => p.dispose());
    const g = new THREE.Group();
    const back = haze();
    back.position.set(0, 1.7, -0.3);
    // the same shape a hair higher and behind: a thin backlight along heads and shoulders
    const light = new THREE.Mesh(shape, rim);
    light.position.set(0, 0.035, -0.02);
    g.add(back, light, new THREE.Mesh(shape, dark));
    if (x > 0) {
      const booth = new THREE.Mesh(new THREE.BoxGeometry(3, 1.25, 0.6), new THREE.MeshBasicMaterial({ color: 0x07080c }));
      booth.position.set(0, 0.63, 0.4);
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(2.7, 0.09), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.85, 0.52, 0.2) }));
      strip.position.set(0, 1.0, 0.71);
      g.add(booth, strip);
    }
    g.position.set(x, DECK_Y, 46);
    g.userData.baseY = DECK_Y;
    return g;
  });
}

/** A faint warm glow on the deck below the LED screen. */
export function screenSpill(): THREE.Mesh {
  const mesh = uvPlane(34, 8, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `varying vec2 vUv;void main(){float x=1.-smoothstep(.55,1.,abs(vUv.x*2.-1.));float a=.15*x*smoothstep(0.,1.,vUv.y);gl_FragColor=vec4(vec3(1.,.72,.4)*a,1.);}`,
  }));
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(0, DECK_Y + 0.02, 45.8);
  return mesh;
}
