import * as THREE from 'three';
import type { QualityTier } from '../../core/types';
import { mulberry32, range } from '../../core/rng';
import type { FrameContext } from '../types';
import { LIP_EMITTERS, SPARK_EMITTERS } from './layout';
import { createSparkShow } from './sparkShow';
import { STREAK_GLSL } from './streak';

const N = SPARK_EMITTERS.length;
const PER: Record<QualityTier, number> = { high: 1100, medium: 650, low: 300 };
const GRAVITY = 22;
const LIFE = 1.7;

/**
 * Cold-spark fountains. Every spark is a closed-form function of time on the GPU: it exists only if
 * it left its nozzle while one of that emitter's two latest jets was open.
 */
export class Sparkulars {
  readonly root = new THREE.Group();
  private geo = new THREE.InstancedBufferGeometry();
  private time = { value: 0 };
  /** Two jets per emitter: (start, end, height). */
  private jets = Array.from({ length: N * 2 }, () => new THREE.Vector3(-99, -99, 0));
  private slot = new Array<number>(N).fill(0);
  private glows: { mat: THREE.ShaderMaterial; emitter: number }[] = [];
  private show = createSparkShow();
  private clock = 0;

  constructor() {
    const r = mulberry32(49);
    const count = PER.high * N;
    const seed = new Float32Array(count * 4);
    const who = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      seed.set([r(), r(), range(r, -1, 1), range(r, -1, 1)], i * 4);
      // interleaved, so drawing fewer instances thins every jet evenly
      who[i] = i % N;
    }
    this.geo.setAttribute('position', new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 0, 1, 0, 1, 1, 0], 3));
    this.geo.setIndex([0, 1, 2, 2, 1, 3]);
    this.geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 4));
    this.geo.setAttribute('aWho', new THREE.InstancedBufferAttribute(who, 1));
    this.geo.instanceCount = count;
    const sparks = new THREE.Mesh(this.geo, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { uTime: this.time, uJet: { value: this.jets }, uAt: { value: SPARK_EMITTERS.map((p) => new THREE.Vector3(...p)) } },
      vertexShader: /* glsl */ `
        attribute vec4 aSeed; attribute float aWho;
        uniform float uTime; uniform vec3 uJet[${N * 2}], uAt[${N}];
        varying vec3 vC; varying vec2 vQ;
        ${STREAK_GLSL}
        void main(){
          int e = int(aWho + .5);
          float life = ${LIFE.toFixed(2)} * (.55 + .45 * aSeed.y);
          float age = mod(uTime + aSeed.x * life, life);
          float born = uTime - age, height = 0.;
          for (int k = 0; k < 2; k++) {
            vec3 j = uJet[e * 2 + k];
            if (born >= j.x && born <= j.y) height = j.z;
          }
          if (height <= 0.) { gl_Position = vec4(2., 2., 2., 1.); return; }
          float up = sqrt(2. * ${GRAVITY}. * height) * (.58 + .42 * sqrt(fract(aSeed.x * 7.13 + aSeed.y)));
          vec3 v = vec3(aSeed.z * 1.25, up, aSeed.w * .8);
          // the truss shooters pour outwards in a falling curtain
          if (e >= ${LIP_EMITTERS}) v = vec3(sign(uAt[e].x) * (1. + 4. * aSeed.y) + aSeed.z * 2., up * .45, aSeed.w * 2.);
          vec3 g = vec3(0., -${GRAVITY}., 0.);
          float back = max(age - .045, 0.);
          vec3 p = uAt[e] + v * age + .5 * g * age * age;
          vec3 q = uAt[e] + v * back + .5 * g * back * back;
          gl_Position = streak(p, q, 2.3 + 1.8 * step(.9, aSeed.y));
          float n = age / life;
          vec3 c = mix(vec3(3.2, 2.7, 1.7), vec3(2.3, 1.25, .28), smoothstep(.02, .3, n));
          c = mix(c, vec3(.8, .22, .03), smoothstep(.62, 1., n));
          float glitter = .55 + .9 * step(.55, fract(aSeed.z * 31. + floor(uTime * 24. + aSeed.w * 9.) * .618));
          vC = c * glitter * (1. - smoothstep(.7, 1., n));
          vQ = position.xy;
        }`,
      fragmentShader: `varying vec3 vC;varying vec2 vQ;void main(){float a=exp(-vQ.y*vQ.y*4.)*(1.-vQ.x*.85);gl_FragColor=vec4(vC*a*.72,1.);}`,
    }));
    sparks.frustumCulled = false;
    sparks.layers.set(1);
    this.root.add(sparks);

    const nozzle = new THREE.MeshBasicMaterial({ color: 0x0b0d12 });
    const box = new THREE.BoxGeometry(0.7, 0.45, 0.7);
    SPARK_EMITTERS.forEach(([x, y, z], emitter) => {
      const body = new THREE.Mesh(box, nozzle);
      body.position.set(x, y - 0.25, z);
      this.root.add(body);
      const glow = (w: number, h: number) => {
        const mat = new THREE.ShaderMaterial({
          transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
          uniforms: { uA: { value: 0 } },
          vertexShader: `varying vec2 vUv;void main(){vUv=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
          fragmentShader: `uniform float uA;varying vec2 vUv;void main(){float d=length(vUv);gl_FragColor=vec4(vec3(1.,.66,.24)*uA*pow(max(1.-d,0.),2.2),1.);}`,
        });
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
        mesh.layers.set(1);
        this.glows.push({ mat, emitter });
        this.root.add(mesh);
        return mesh;
      };
      glow(2.6, 2.6).position.set(x, y + 0.2, z + 0.4);
      // warm light thrown back onto the deck
      if (emitter < LIP_EMITTERS) {
        const pool = glow(6, 5);
        pool.rotation.x = -Math.PI / 2;
        pool.position.set(x, 0.74, z - 1.6);
      }
    });
    this.setQuality('high');
  }

  update(ctx: FrameContext, hot: boolean): void {
    this.clock += ctx.dt;
    const t = this.clock;
    this.time.value = t;
    for (const j of this.show.cues({ time: t, phase: ctx.phase, hot, bass: ctx.bass, reducedMotion: ctx.reducedMotion })) {
      const k = this.slot[j.emitter]!;
      this.slot[j.emitter] = 1 - k;
      this.jets[j.emitter * 2 + k]!.set(j.start, j.end, j.height);
    }
    if (ctx.reducedMotion) for (const j of this.jets) j.set(-99, -99, 0);
    for (const g of this.glows) {
      let a = 0;
      for (let k = 0; k < 2; k++) {
        const j = this.jets[g.emitter * 2 + k]!;
        if (t >= j.x) a = Math.max(a, Math.min(1, (t - j.x) * 8) * Math.max(0, 1 - Math.max(0, t - j.y) / 0.6));
      }
      g.mat.uniforms.uA!.value = a * 0.4;
    }
  }

  setQuality(t: QualityTier): void { this.geo.instanceCount = PER[t] * N; }
}
