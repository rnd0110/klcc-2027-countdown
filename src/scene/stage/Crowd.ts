import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { QualityTier } from '../../core/types';
import { mulberry32, range } from '../../core/rng';
import type { FrameContext } from '../types';

export const CROWD_COUNT: Record<QualityTier, number> = { high: 6500, medium: 3200, low: 1200 };
/** Silhouette rows, front of the promenade last: [z, head height] */
const ROWS: [number, number][] = [[86, 1.9], [93, 1.8], [100, 1.75], [108, 1.7], [116, 1.6]];
const PER_ROW = 120;
const GOLD_A = new THREE.Color(1, 0.72, 0.28);
const GOLD_B = new THREE.Color(0.97, 0.82, 0.5);

/** Where the park meets the water. */
export const PROMENADE_Z = 51.5;

/** Dark wet paving behind a low wall and rail, so the crowd stands on KLCC Park, not on the lake. */
function promenade(): THREE.Group {
  const g = new THREE.Group();
  const paving = new THREE.Mesh(new THREE.PlaneGeometry(260, 140).rotateX(-Math.PI / 2),
    // not quite opaque: the towers' reflection still ghosts through, as on wet stone
    new THREE.MeshBasicMaterial({ color: 0x06070b, transparent: true, opacity: 0.8, depthWrite: false }));
  paving.position.set(0, 0.1, PROMENADE_Z + 70);
  const wall = new THREE.Mesh(new THREE.BoxGeometry(260, 0.9, 0.5), new THREE.MeshBasicMaterial({ color: 0x0b0c11 }));
  wall.position.set(0, 0, PROMENADE_Z);
  const rail = new THREE.Mesh(new THREE.BoxGeometry(260, 0.06, 0.06), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.32, 0.25, 0.14) }));
  rail.position.set(0, 0.95, PROMENADE_Z);
  g.add(paving, wall, rail);
  const posts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.08, 0.5, 0.08), wall.material, 87);
  const d = new THREE.Object3D();
  for (let i = 0; i < 87; i++) {
    d.position.set(-129 + i * 3, 0.7, PROMENADE_Z);
    d.updateMatrix();
    posts.setMatrixAt(i, d.matrix);
  }
  g.add(posts);
  g.traverse((o) => o.layers.set(1));
  return g;
}

/** A packed light-sea filling the promenade, with rows of cheering silhouettes through it. */
export class Crowd {
  readonly root = new THREE.Group();
  private mat: THREE.ShaderMaterial;
  private geo = new THREE.BufferGeometry();
  private rows: THREE.InstancedMesh[] = [];

  constructor() {
    const r = mulberry32(84);
    const pos: number[] = [];
    const data: number[] = [];
    for (let i = 0; i < CROWD_COUNT.high; i++) {
      // random order, so drawing fewer points thins the crowd evenly
      const z = range(r, 50, 120);
      // the middle stays behind the stage deck; the flanks come forward
      const x = range(r, -120, 120);
      pos.push(x, 0.5 + ((z - 50) / 70) * 1.3 + range(r, 0, 1.1), Math.abs(x) < 25 ? Math.max(z, 54) : z);
      data.push(r() * 6.28, Math.floor(r() * 5), r());
    }
    this.geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    this.geo.setAttribute('aD', new THREE.Float32BufferAttribute(data, 3));
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 }, uLit: { value: 0.35 }, uRise: { value: 0 }, uBeat: { value: 0 }, uPx: { value: 1 }, uSway: { value: 1 },
        uPairA: { value: new THREE.Color(1, 0.72, 0.28) }, uPairB: { value: new THREE.Color(0.97, 0.82, 0.5) },
      },
      vertexShader: `attribute vec3 aD;uniform float uTime,uLit,uRise,uBeat,uPx,uSway;uniform vec3 uPairA,uPairB;varying vec3 vC;varying vec2 vRot;varying float vStick;
        void main(){vec3 p=position;
        // lightsticks swing as a wave that travels across the plaza
        float swing=sin(uTime*(1.6+uRise*2.6)+p.x*.11+aD.x*.35);
        p.x+=swing*(.22+.3*uRise)*uSway;
        p.y+=uRise*(.25+.8*uBeat*step(.25,aD.z))*uSway+sin(uTime*2.2+p.x*.17+p.z*.2)*.12*uSway;
        vStick=step(fract(aD.x*3.17),.7);
        // up to 25 degrees either way
        float tilt=(fract(aD.x*7.91)*2.-1.)*.3+swing*.14*uSway;vRot=vec2(cos(tilt),sin(tilt));
        vec4 mv=modelViewMatrix*vec4(p,1.);gl_Position=projectionMatrix*mv;gl_PointSize=uPx*(1.+aD.z)*230./max(-mv.z,8.)*(1.+1.1*vStick);
        float on=step(aD.z,uLit);
        vec3 c=aD.y<1.?vec3(1.,.62,.22):aD.y<2.?vec3(.97,.82,.5):aD.y<3.?vec3(.3,.82,1.):aD.y<4.?vec3(1.,.42,.6):vec3(.92,.94,1.);
        // four in five follow the stage
        if(fract(aD.x*5.33)<.8)c=aD.y<2.5?uPairA:uPairB;
        vC=c*(on*(.5+.6*uBeat*uRise+.15*uBeat)+.05);}`,
      fragmentShader: `varying vec3 vC;varying vec2 vRot;varying float vStick;
        void main(){vec2 q=gl_PointCoord-.5;
        if(vStick<.5){float d=length(q);if(d>.5)discard;gl_FragColor=vec4(vC*(1.-d*1.8),1.);return;}
        q=mat2(vRot.x,-vRot.y,vRot.y,vRot.x)*q;
        // a capsule one unit wide and four tall
        float d=length(vec2(q.x,max(abs(q.y)-.33,0.)))/.11;if(d>1.)discard;
        gl_FragColor=vec4(vC*(1.-d*d*.75)*1.15,1.);}`,
    });
    const points = new THREE.Points(this.geo, this.mat);
    points.layers.set(1);
    points.frustumCulled = false;
    this.root.add(points);

    this.root.add(promenade());

    // two fans: both arms thrown up, and one arm up with a lightstick
    const limb = (x: number, y: number, tilt: number) => new THREE.CapsuleGeometry(0.12, 1.1, 2, 5).rotateZ(tilt).translate(x, y, 0);
    const torso = () => [new THREE.SphereGeometry(0.4, 9, 7), new THREE.CapsuleGeometry(0.52, 0.9, 2, 8).translate(0, -1.05, 0)];
    const fan = (parts: THREE.BufferGeometry[]) => {
      const g = mergeGeometries(parts);
      parts.forEach((p) => p.dispose());
      return g;
    };
    const shapes = [
      fan([...torso(), limb(-0.68, 0.2, 0.38), limb(0.68, 0.2, -0.38)]),
      fan([...torso(), limb(0.66, 0.25, -0.22), limb(-0.6, -0.95, -0.2)]),
    ];
    const black = new THREE.MeshBasicMaterial({ color: 0x010102 });
    const d = new THREE.Object3D();
    ROWS.forEach(([z, y], row) => {
      const meshes = shapes.map((g) => new THREE.InstancedMesh(g, black, PER_ROW));
      const used = [0, 0];
      for (let i = 0; i < PER_ROW; i++) {
        const kind = r() < 0.55 ? 0 : 1;
        const s = range(r, 0.82, 1.12);
        d.position.set(-96 + (i + (row % 2) * 0.5) * (192 / PER_ROW) + range(r, -0.45, 0.45), y + range(r, -0.4, 0.55), z + range(r, -1.6, 1.6));
        d.rotation.set(0, 0, range(r, -0.09, 0.09));
        d.scale.set((r() < 0.5 ? -1 : 1) * s, s, s);
        d.updateMatrix();
        meshes[kind]!.setMatrixAt(used[kind]!++, d.matrix);
      }
      meshes.forEach((m, kind) => {
        m.count = used[kind]!;
        m.material = black;
        m.layers.set(1);
        m.frustumCulled = false;
        m.userData.row = row;
        this.rows.push(m);
        this.root.add(m);
      });
    });
    // mirrored instances flip the winding
    black.side = THREE.DoubleSide;
  }

  setPixelRatio(p: number): void { this.mat.uniforms.uPx!.value = p; }

  /** Follows the rig's phrase colours; gold before midnight. */
  setPalette(pair: readonly [THREE.Color, THREE.Color], festival: boolean): void {
    (this.mat.uniforms.uPairA!.value as THREE.Color).copy(festival ? pair[0] : GOLD_A);
    (this.mat.uniforms.uPairB!.value as THREE.Color).copy(festival ? pair[1] : GOLD_B);
  }

  update(ctx: FrameContext): void {
    const u = this.mat.uniforms;
    const hot = ctx.phase === 'celebrating';
    const k = Math.min(1, ctx.dt * 1.5);
    u.uTime!.value = ctx.time % 3600;
    u.uLit!.value += ((hot ? 1 : ctx.phase === 'final10' ? 0.75 : 0.42) - u.uLit!.value) * k;
    u.uRise!.value += ((hot ? 1 : ctx.phase === 'final10' ? 0.8 : 0.12) - u.uRise!.value) * k;
    u.uBeat!.value = ctx.beat;
    u.uSway!.value = ctx.reducedMotion ? 0 : 1;
    for (const m of this.rows) {
      // neighbouring rows jump slightly out of step
      const lag = 1 - 0.35 * ((m.userData.row as number) % 2);
      m.position.y = ctx.reducedMotion ? 0 : u.uRise!.value * ctx.beat * 0.55 * lag;
    }
  }
  setQuality(t: QualityTier): void {
    this.geo.setDrawRange(0, CROWD_COUNT[t]);
    // low keeps three rows so the plaza still reads as full
    for (const m of this.rows) m.visible = t !== 'low' || (m.userData.row as number) % 2 === 0;
  }
}
