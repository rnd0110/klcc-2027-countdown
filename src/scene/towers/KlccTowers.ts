import * as THREE from 'three';
import type { QualityTier, TowerStatus, Vec3 } from '../../core/types';
import type { SharedEvents } from '../../core/PartyEventBus';
import { mulberry32, range } from '../../core/rng';
import type { Scope } from '../../core/Scheduler';
import { disposeTree, type EmitterSpec, type FrameContext, type SceneModule, type ShellSpec } from '../types';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ANNEX_X, cornice, CROWN, crownRadius, loft, radiusAt, ribbing, SPIRE_Y, TIERS, TOWER_X } from './towerGeometry';
import { createFacadeMaterial, createFacadeUniforms, createSteelMaterial, patchClip, type FacadeUniforms } from './facadeMaterial';
import * as C from './collapse';
import { Rubble } from './Rubble';
import type { Smoke } from '../Smoke';
import type { Debris } from '../Debris';

export interface TowerDeps {
  fx: {
    emit(e: EmitterSpec, seed: number): void;
    burst(s: ShellSpec): void;
    rings: { spawn(p: Vec3, time: number): void };
  };
  smoke: Smoke;
  debris: Debris;
  scope: Scope;
  shake(trauma: number): void;
  setShakeFloor(trauma: number): void;
  flash(amount: number): void;
  splash(): void;
}

interface Shear { group: THREE.Group; at: number; home: THREE.Vector3; p0: THREE.Vector3; v: THREE.Vector3; q0: THREE.Quaternion; spin: THREE.Vector3; loose: boolean; t0: number }

interface Tower {
  side: -1 | 1;
  group: THREE.Group;
  u: FacadeUniforms;
  shears: Shear[];
  beacons: THREE.Mesh[];
  halo: THREE.Sprite;
  hitHead: number;
  hits: { born: number; azimuth: number; y: number }[];
}

function radialGlow(): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const g = canvas.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  // a Gaussian that reaches exactly zero at the rim
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    grad.addColorStop(t, `rgba(255,255,255,${Math.max(0, (Math.exp(-4.5 * t * t) - Math.exp(-4.5)) / (1 - Math.exp(-4.5)))})`);
  }
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
}

export class KlccTowers implements SceneModule {
  readonly root = new THREE.Group();
  readonly hitProxies: THREE.Mesh[] = [];
  readonly rubble = new Rubble();
  status: TowerStatus = 'standing';

  private towers: Tower[] = [];
  private bridge = new THREE.Group();
  private halves: { group: THREE.Group; side: -1 | 1; struts: THREE.Group }[] = [];
  private bridgeU = createFacadeUniforms();
  private t0 = -1;
  private seed = 1;
  private fired = new Set<string>();
  private now = 0;
  private hp = 100;
  private smokeTimer = 0;
  private haloMap = radialGlow();
  /** Mall roofs above the plaza; they are gone while the rubble lies there. */
  private podiumRoofs = new THREE.Group();

  constructor(private deps: TowerDeps) {
    this.buildPodium();
    this.root.add(this.rubble.root);
    this.towers = [this.buildTower(-1), this.buildTower(1)];
    this.buildBridge();
    const hidden = new THREE.MeshBasicMaterial({ visible: false });
    for (const side of [-1, 1] as const) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(5.2, 5.2, 90, 10), hidden);
      m.position.set(side * TOWER_X, 45, 0);
      m.userData = { side: side < 0 ? 'L' : 'R' };
      this.hitProxies.push(m);
    }
    const bridgeProxy = new THREE.Mesh(new THREE.BoxGeometry(12, 4, 2), hidden);
    bridgeProxy.position.set(0, 34, 0);
    bridgeProxy.userData = { side: 'L' };
    this.hitProxies.push(bridgeProxy);
    for (const p of this.hitProxies) p.updateMatrixWorld();
  }

  /**
   * Suria KLCC: layered curved mall in front of the lake's far edge. The plaza deck stays at y 2.4;
   * the upper roofs reach about 4.2.
   */
  private buildPodium(): void {
    const stone = new THREE.MeshStandardMaterial({ color: 0x232a36, roughness: 0.65, metalness: 0.45 });
    const roof = new THREE.MeshStandardMaterial({ color: 0xc3ccda, roughness: 0.3, metalness: 0.9, emissive: 0x3a4250 });
    const atrium = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffd48a).multiplyScalar(0.55) });
    const mullion = new THREE.MeshBasicMaterial({ color: 0x1a1c22 });
    /** A plan with a straight back and a bowed front, extruded from y0 to y1. */
    const slab = (parent: THREE.Group, half: number, back: number, side: number, front: number, y0: number, y1: number, mat: THREE.Material) => {
      const shape = new THREE.Shape();
      // shape y is world -z
      shape.moveTo(-half, -back);
      shape.lineTo(half, -back);
      shape.lineTo(half, -side);
      shape.quadraticCurveTo(0, -(2 * front - side), -half, -side);
      shape.closePath();
      const geo = new THREE.ExtrudeGeometry(shape, { depth: y1 - y0, bevelEnabled: false, curveSegments: 32 });
      geo.rotateX(-Math.PI / 2);
      const m = new THREE.Mesh(geo, mat);
      m.position.y = y0;
      parent.add(m);
    };
    const posts = (parent: THREE.Group, half: number, side: number, front: number, y0: number, y1: number, count: number) => {
      const curve = new THREE.QuadraticBezierCurve(new THREE.Vector2(-half, side), new THREE.Vector2(0, 2 * front - side), new THREE.Vector2(half, side));
      const parts = Array.from({ length: count + 1 }, (_, i) => {
        const p = curve.getPoint(i / count);
        return new THREE.BoxGeometry(0.11, y1 - y0, 0.11).translate(p.x, (y0 + y1) / 2, p.y + 0.02);
      });
      parent.add(new THREE.Mesh(mergeGeometries(parts), mullion));
      parts.forEach((g) => g.dispose());
    };
    const base = new THREE.Group();
    slab(base, 23, -9, 6, 9.4, 0, 0.3, stone);
    slab(base, 22.4, -8.6, 5.6, 9, 0.3, 1.05, atrium);
    slab(base, 23, -9, 6, 9.4, 1.05, 1.25, roof);
    slab(base, 21.6, -8.4, 5.1, 8.3, 1.25, 2.15, atrium);
    slab(base, 22.2, -8.8, 5.5, 8.7, 2.15, 2.4, roof);
    posts(base, 22.4, 5.6, 9, 0.3, 1.05, 56);
    posts(base, 21.6, 5.1, 8.3, 1.25, 2.15, 48);
    const roofs = this.podiumRoofs;
    slab(roofs, 19, -7.5, 3.6, 7, 2.4, 3.05, atrium);
    slab(roofs, 19.6, -7.8, 4, 7.4, 3.05, 3.28, roof);
    posts(roofs, 19, 3.6, 7, 2.4, 3.05, 40);
    // the central atrium drum with its shallow stainless canopy
    const drum = (r0: number, r1: number, y0: number, y1: number, mat: THREE.Material) => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, y1 - y0, 40), mat);
      m.position.set(0, (y0 + y1) / 2, 3.2);
      roofs.add(m);
    };
    drum(4.3, 4.3, 3.28, 3.75, atrium);
    drum(4.7, 4.5, 3.75, 3.92, roof);
    drum(3.2, 0.5, 3.92, 4.2, roof);
    this.root.add(base, roofs);
  }

  private buildTower(side: -1 | 1): Tower {
    const u = createFacadeUniforms();
    const facade = createFacadeMaterial(u);
    const ledge = createSteelMaterial(u, 0.5);
    const rib = createSteelMaterial(u, 0.3);
    const crown = createSteelMaterial(u, 0.68);
    const beaconMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 0.35, 0.2) });
    patchClip(beaconMat, u, undefined, 'clip-basic-v1');
    const group = new THREE.Group();
    group.position.x = side * TOWER_X;
    this.root.add(group);

    const shears: Shear[] = [];
    /** A shearable section pivots at `pivot` so it can spin when it breaks off. */
    const section = (pivot: number, at: number) => {
      const g = new THREE.Group();
      g.position.y = pivot;
      group.add(g);
      shears.push({ group: g, at, home: g.position.clone(), p0: new THREE.Vector3(), v: new THREE.Vector3(), q0: new THREE.Quaternion(), spin: new THREE.Vector3(), loose: false, t0: 0 });
      return g;
    };
    const s2 = section(56, 3.8);
    const s3 = section(65, 3.2);
    const s4 = section(78, 2.6);
    const parents: THREE.Group[] = [group, s2, s3, s4, s4];
    TIERS.forEach(([y0, y1, r0, r1], i) => {
      const parent = parents[i]!;
      const pivot = parent === group ? 0 : parent.position.y;
      const body = new THREE.Mesh(loft(r0, r1, y0, y1), facade);
      body.position.y = -pivot;
      const lip = new THREE.Mesh(cornice(r1, y1), ledge);
      lip.position.y = -pivot;
      const steel = new THREE.Mesh(ribbing(r0, r1, y0, y1), rib);
      steel.position.y = -pivot;
      parent.add(body, lip, steel);
    });
    const add = (geo: THREE.BufferGeometry, y: number, mat: THREE.Material = ledge) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.y = y - s4.position.y;
      s4.add(m);
      return m;
    };
    // crown: the ribbed stainless dome above floor 88
    const rise = CROWN.y1 - CROWN.y0;
    const curve = Array.from({ length: 21 }, (_, i) => new THREE.Vector2(crownRadius(i / 20), (i / 20) * rise));
    add(new THREE.LatheGeometry(curve, 32), CROWN.y0, crown);
    for (let k = 0; k < 16; k++) {
      const a = (k * Math.PI) / 8;
      const path = new THREE.CatmullRomCurve3(curve.map((p) => new THREE.Vector3(Math.cos(a) * (p.x + 0.02), p.y, Math.sin(a) * (p.x + 0.02))));
      add(new THREE.TubeGeometry(path, 20, 0.045, 5), CROWN.y0, ledge);
    }
    for (const t of [0, 0.28, 0.54, 0.77, 1]) add(new THREE.TorusGeometry(crownRadius(t) + 0.03, 0.06, 6, 40), CROWN.y0 + t * rise, ledge).rotation.x = Math.PI / 2;
    // pinnacle mast with tight structural collars
    add(new THREE.CylinderGeometry(0.24, 0.7, 5.8, 16), 82.1, crown);
    for (let i = 0; i < 9; i++) {
      const y = 79.5 + i * 0.57;
      const mast = 0.7 - ((y - CROWN.y1) / 5.8) * 0.46;
      add(new THREE.TorusGeometry(mast + 0.08, 0.045, 6, 24), y, ledge).rotation.x = Math.PI / 2;
    }
    // ring ball and needle
    add(new THREE.SphereGeometry(0.56, 24, 18), 85.2, crown);
    for (const dy of [-0.25, 0, 0.25]) add(new THREE.TorusGeometry(Math.sqrt(0.56 ** 2 - dy ** 2) + 0.05, 0.03, 6, 32), 85.2 + dy, ledge).rotation.x = Math.PI / 2;
    add(new THREE.CylinderGeometry(0.04, 0.18, 4.7, 8), 88.05, crown);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.haloMap, color: 0xdce9ff, transparent: true, opacity: 0.14, depthWrite: false, blending: THREE.AdditiveBlending }));
    halo.scale.set(11, 18, 1);
    halo.position.y = 81 - s4.position.y;
    s4.add(halo);
    const beacons = [add(new THREE.SphereGeometry(0.22, 10, 10), 90.5, beaconMat)];

    this.buildBustle(group, side, facade, ledge, crown);

    return { side, group, u, shears, beacons, halo, hitHead: 0, hits: [] };
  }

  /** The 44-storey bustle on the outer side, with its three-stage domed cap and small pinnacle. */
  private buildBustle(group: THREE.Group, side: -1 | 1, facade: THREE.Material, ledge: THREE.Material, crown: THREE.Material): void {
    const bustle = new THREE.Group();
    bustle.position.set(side * ANNEX_X, 0, -2.5);
    group.add(bustle);
    // geometry carries its own height so the facade's floor bands line up with the tower's
    const add = (geo: THREE.BufferGeometry, y: number, mat: THREE.Material) => {
      geo.translate(0, y, 0);
      bustle.add(new THREE.Mesh(geo, mat));
    };
    const ring = (r: number, y: number, tube: number) => add(new THREE.TorusGeometry(r, tube, 6, 40).rotateX(Math.PI / 2), y, ledge);
    const drum = (r: number, y0: number, y1: number) => {
      add(new THREE.CylinderGeometry(r, r, y1 - y0, 32), (y0 + y1) / 2, facade);
      ring(r + 0.04, y1, 0.11);
    };
    drum(2.45, 0, 37.5);
    for (let y = 5.1; y < 37; y += 2.55) ring(2.47, y, 0.045);
    drum(1.95, 37.5, 38.8);
    drum(1.4, 38.8, 40);
    add(new THREE.SphereGeometry(0.95, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2), 40, crown);
    add(new THREE.CylinderGeometry(0.05, 0.16, 2.4, 8), 42.1, crown);
    add(new THREE.SphereGeometry(0.22, 10, 8), 41.6, crown);
  }

  /** Floors 41–42: a double-deck glass bridge, on two inverted-V legs meeting at one pin joint. */
  private buildBridge(): void {
    const steel = createSteelMaterial(this.bridgeU, 0.34);
    const glaze = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xd8eaff).multiplyScalar(0.95) });
    const uplight = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xe6f0ff).multiplyScalar(0.7) });
    patchClip(glaze, this.bridgeU, undefined, 'clip-basic-v1');
    patchClip(uplight, this.bridgeU, undefined, 'clip-basic-v1');
    this.bridge.position.y = C.BRIDGE_Y;
    const up = new THREE.Vector3(0, 1, 0);
    for (const side of [-1, 1] as const) {
      const half = new THREE.Group();
      half.position.x = side * 3;
      /** A box given in world coordinates, placed in this half. */
      const box = (parent: THREE.Group, w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
        m.position.set(x - side * 3, y - C.BRIDGE_Y, z);
        parent.add(m);
      };
      const mid = side * 3;
      // stainless floor, mid slab and roof around two recessed observation decks
      for (const [y, h] of [[33.64, 0.22], [34.2, 0.18], [34.76, 0.16]] as const) box(half, 6.05, h, 1.4, mid, y, 0, steel);
      for (const y of [33.93, 34.485]) box(half, 6.05, 0.39, 1.2, mid, y, 0, glaze);
      for (let i = 0; i <= 10; i++) for (const z of [-0.62, 0.62]) box(half, 0.05, 1.0, 0.04, side * i * 0.6, 34.2, z, steel);
      box(half, 0.45, 1.55, 1.6, side * 5.85, 34.2, 0, steel);

      const struts = new THREE.Group();
      const foot = new THREE.Vector3(side * 5.65 - mid, 24 - C.BRIDGE_Y, 0);
      const head = new THREE.Vector3(side * 0.3 - mid, 32.65 - C.BRIDGE_Y, 0);
      const axis = head.clone().sub(foot);
      const length = axis.length();
      axis.normalize();
      const rod = (radius: number, len: number, at: number, mat: THREE.Material, z = 0) => {
        const m = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, len, 12), mat);
        m.position.copy(foot).addScaledVector(axis, length * at);
        m.position.z = z;
        m.quaternion.setFromUnitVectors(up, axis);
        struts.add(m);
      };
      rod(0.25, length, 0.5, steel);
      rod(0.045, length, 0.5, uplight, 0.24);
      rod(0.36, 0.5, 0.03, steel);
      // half of the spherical pin joint, and its neck up to the deck
      const hub = new THREE.Mesh(new THREE.SphereGeometry(0.55, 14, 16, side < 0 ? -Math.PI / 2 : Math.PI / 2, Math.PI), steel);
      hub.position.set(-mid, 32.8 - C.BRIDGE_Y, 0);
      struts.add(hub);
      box(struts, 0.22, 0.3, 0.6, side * 0.11, 33.4, 0, steel);
      half.add(struts);
      this.bridge.add(half);
      this.halves.push({ group: half, side, struts });
    }
    this.root.add(this.bridge);
  }

  // ───────── fireworks from the towers ─────────
  ignite(intense: boolean, seed: number): void {
    if (this.status !== 'standing') return;
    const r = mulberry32(seed);
    const ys = [20, 31, 42, 53, 64];
    const tiers = intense ? ys : [ys[Math.floor(r() * 5)]!, ys[Math.floor(r() * 5)]!];
    tiers.forEach((y, i) => {
      const run = () => {
        if (this.status !== 'standing') return;
        for (const t of this.towers) {
          for (const face of intense ? [-1, 1] : [t.side]) {
            const radius = radiusAt(y);
            this.deps.fx.emit({
              origin: [t.side * TOWER_X + face * radius, y, 3], dir: [face, 0.55, 0.05], spread: 0.22, speed: [11, 20],
              count: intense ? 16 : 8, life: [1.3, 1.7], drag: 1.2, gravity: 11, palette: 'champagne', size: 1.1, trail: 0.3,
            }, (seed + y * 7 + face + t.side * 13) >>> 0);
          }
        }
      };
      if (intense) this.deps.scope.after(i * 0.09, run);
      else run();
    });
    if (!intense) return;
    for (let k = 0; k < 3; k++) {
      this.deps.scope.after(k * 0.2, () => {
        if (this.status !== 'standing') return;
        for (const t of this.towers) {
          this.deps.fx.emit({
            origin: [t.side * TOWER_X, SPIRE_Y, 0], dir: [0, 1, 0], spread: 0.5, speed: [16, 30], count: 20,
            life: [1.4, 2.2], drag: 1.1, gravity: 10, palette: 'champagne', size: 1.4, trail: 0.4,
          }, (seed + k * 31 + t.side) >>> 0);
        }
      });
    }
    for (let k = 0; k < 8; k++) {
      this.deps.scope.after(k * 0.22, () => {
        if (this.status !== 'standing') return;
        const s = mulberry32((seed + k) >>> 0);
        for (let i = 0; i < 6; i++) {
          this.deps.fx.emit({
            origin: [range(s, -5.6, 5.6), 33.4, range(s, -0.6, 0.6)], dir: [range(s, -0.3, 0.3), -1, range(s, -0.2, 0.2)], spread: 0.05,
            speed: [1.8, 2.4], count: 5, life: [2.2, 2.8], drag: 0.5, gravity: 7, palette: 'champagne', size: 1, trail: 0.7,
          }, (seed + k * 100 + i) >>> 0);
        }
      });
    }
  }

  // ───────── damage ─────────
  applyHit(hit: SharedEvents['tower:damage'], hpAfter: number): void {
    const t = this.towers[hit.side === 'L' ? 0 : 1]!;
    const y = Math.min(72, Math.max(8, hit.y));
    const slot = t.hitHead++ % 5;
    t.u.uHits.value[slot]!.set(hit.azimuth, y, 0, 0);
    t.hits[slot] = { born: this.now, azimuth: hit.azimuth, y };
    this.hp = hpAfter;
    const p: Vec3 = [t.side * TOWER_X + Math.cos(hit.azimuth) * radiusAt(y), y, Math.sin(hit.azimuth) * radiusAt(y)];
    const seed = Math.floor(this.now * 1000) >>> 0;
    const r = mulberry32(seed);
    this.deps.fx.emit({ origin: p, dir: [Math.cos(hit.azimuth), 0.3, Math.sin(hit.azimuth)], spread: 0.9, speed: [8, 26], count: 40,
      life: [0.6, 1.5], drag: 1.4, gravity: 14, palette: 'ember', size: 1.2, trail: 0.18 }, seed);
    this.deps.debris.scatter(r, p, 12, 8);
    for (let i = 0; i < 6; i++) {
      this.deps.smoke.puff({ p, v: [range(r, -2, 2), range(r, 0.5, 3), range(r, 0, 3)], life: range(r, 2, 3.5), size: [1, range(r, 3, 6)], alpha: 0.55, warm: 0.5 });
    }
    this.deps.fx.rings.spawn(p, performance.now() / 1000);
    this.deps.shake(0.25);
  }

  get integrity(): number { return this.hp; }

  // ───────── collapse ─────────
  collapse(seed: number): void {
    this.deps.scope.cancel();
    this.status = 'collapsing';
    this.seed = seed;
    this.t0 = this.now;
    this.fired.clear();
    this.deps.flash(0.3);
  }

  private once(key: string, t: number, at: number, fn: () => void): void {
    if (t < at || this.fired.has(key)) return;
    this.fired.add(key);
    fn();
  }

  private updateCollapse(t: number): void {
    const r = mulberry32((this.seed + Math.floor(t * 60)) >>> 0);
    this.deps.setShakeFloor(C.trauma(t));
    for (const tw of this.towers) tw.u.uPower.value = t < C.SILENCE ? 1 : Math.max(0, 1 - (t - C.SILENCE) * 8);

    for (const h of this.halves) {
      const y = C.bridgeY(t);
      h.group.position.y = y - C.BRIDGE_Y;
      h.group.position.x = h.side * (3 + Math.min(t, C.bridgeLanding()) * 0.35);
      h.group.rotation.z = -h.side * C.bridgeRoll(t);
      const ts = Math.max(0, t - C.STRUT_DELAY);
      h.struts.position.y = -1.6 * ts * ts;
      h.struts.rotation.z = h.side * ts * 0.4;
    }
    this.once('splash', t, C.bridgeLanding(), () => {
      this.deps.splash();
      for (let i = 0; i < 14; i++) {
        this.deps.smoke.puff({ p: [range(r, -7, 7), 3, range(r, -1, 3)], v: [range(r, -5, 5), range(r, 1, 6), range(r, -2, 5)], life: 3.5, size: [1.5, 7], alpha: 0.6, warm: 0.8 });
      }
    });

    for (let i = 0; i < 6; i++) {
      this.once(`burst${i}`, t, 0.4 + i * 0.35, () => {
        const side = i % 2 ? 1 : -1;
        this.deps.fx.burst({ type: 'mega', palette: i % 3 === 0 ? 'ember' : 'champagne', target: [side * TOWER_X, 16 + i * 10, 4], seed: (this.seed + i) >>> 0, mega: true, hitsTower: false });
      });
    }

    const lean = C.theta(t);
    const drop = C.sink(t);
    const towersGone = t >= C.RUBBLE_AT;
    for (const tw of this.towers) {
      // left falls left (+z), right falls right (-z)
      tw.group.rotation.z = -tw.side * lean;
      tw.group.position.y = drop;
      for (const s of tw.shears) {
        if (!s.loose && t >= s.at) this.shear(tw, s, t);
        if (s.loose) {
          const u = t - s.t0;
          s.group.position.set(s.p0.x + s.v.x * u, s.p0.y + s.v.y * u - 8 * u * u, s.p0.z + s.v.z * u);
          s.group.rotation.set(s.spin.x * u, 0, s.spin.z * u);
          s.group.quaternion.multiply(s.q0);
          s.group.visible = !towersGone && s.group.position.y > -6;
        }
      }
      tw.group.visible = !towersGone;
    }

    // 420 chunks from the break lines
    for (let wave = 0; wave < 14; wave++) {
      this.once(`chunk${wave}`, t, 1.2 + wave * 0.3, () => {
        for (const tw of this.towers) {
          const h = 12 + ((wave * 13) % 56);
          const x = tw.side * TOWER_X - tw.side * Math.sin(lean) * h * -1;
          this.deps.debris.scatter(r, [x, Math.max(3, h * Math.cos(lean) + drop), 0], 15, 10);
        }
      });
    }
    this.once('dust', t, 3, () => this.deps.smoke.dustRing(mulberry32(this.seed)));
    this.once('rubble', t, C.RUBBLE_AT, () => {
      this.rubble.root.visible = true;
      this.rubble.dissolve = 1;
      this.bridge.visible = false;
      this.deps.smoke.dustRing(mulberry32(this.seed + 1));
      this.deps.flash(0.3);
    });
  }

  private shear(tw: Tower, s: Shear, t: number): void {
    this.root.attach(s.group);
    s.loose = true;
    s.t0 = t;
    s.p0.copy(s.group.position);
    s.q0.copy(s.group.quaternion);
    const radius = s.home.y;
    const rate = C.thetaRate(t) * radius;
    const th = C.theta(t);
    s.v.set(tw.side * Math.cos(th) * rate, -Math.sin(th) * rate * 0.5, (s.at % 1) * 4 - 1);
    s.spin.set((s.at % 0.7) - 0.3, 0, -tw.side * (0.6 + (s.at % 0.5)));
  }

  private restore(): void {
    this.t0 = -1;
    this.fired.clear();
    this.deps.setShakeFloor(0);
    for (const tw of this.towers) {
      tw.group.visible = true;
      tw.group.rotation.set(0, 0, 0);
      tw.group.position.y = 0;
      for (const s of tw.shears) {
        tw.group.add(s.group);
        s.group.position.copy(s.home);
        s.group.quaternion.identity();
        s.group.visible = true;
        s.loose = false;
      }
      tw.u.uPower.value = 1;
    }
    this.bridge.visible = true;
    this.bridge.position.set(0, C.BRIDGE_Y, 0);
    for (const h of this.halves) {
      h.group.position.set(h.side * 3, 0, 0);
      h.group.rotation.set(0, 0, 0);
      h.struts.position.set(0, 0, 0);
      h.struts.rotation.set(0, 0, 0);
    }
  }

  private clearDamage(): void {
    for (const tw of this.towers) {
      tw.hits = [];
      tw.hitHead = 0;
      for (const v of tw.u.uHits.value) v.set(0, -99, 0, 0);
      tw.u.uFailY.value = 999;
    }
    this.hp = 100;
  }

  /** Instant: for rehearsal and reset. */
  reset(): void {
    this.deps.scope.cancel();
    this.restore();
    this.clearDamage();
    this.deps.smoke.clear();
    this.deps.debris.clear();
    this.rubble.root.visible = false;
    this.setBuild(999, 999);
    this.status = 'standing';
  }

  private setBuild(y: number, lit: number): void {
    for (const tw of this.towers) { tw.u.uBuildY.value = y; tw.u.uLitY.value = lit; }
  }

  rebuild(): void {
    this.deps.scope.cancel();
    this.status = 'rebuilding';
    this.restore();
    this.clearDamage();
    this.deps.debris.clear();
    this.deps.smoke.clear();
    this.t0 = this.now;
    this.setBuild(-1, -1);
    this.bridge.visible = false;
    this.rubble.root.visible = true;
  }

  private updateRebuild(t: number): void {
    const seg = (a: number, b: number) => Math.min(1, Math.max(0, (t - a) / (b - a)));
    this.rubble.dissolve = 1 - seg(0, 0.6);
    this.once('motes', t, 0.05, () => {
      for (const s of [-1, 1]) {
        this.deps.fx.emit({ origin: [s * TOWER_X, 4, 2], dir: [0, 1, 0], spread: 1.2, speed: [3, 14], count: 90,
          life: [0.8, 2], drag: 1.2, gravity: -2, palette: 'champagne', size: 1.2, trail: 0.15 }, 77 + s);
      }
    });
    if (t >= 0.6) this.rubble.root.visible = false;
    const build = t >= 3 ? 999 : seg(0.4, 3) * SPIRE_Y;
    const lit = t >= 4 ? 999 : seg(3.2, 4) * SPIRE_Y - 0.01;
    this.setBuild(build, lit);
    if (t >= 2.8) {
      this.bridge.visible = true;
      const k = 1 - seg(2.8, 3.2);
      for (const h of this.halves) h.group.position.x = h.side * (3 + 11 * k * k);
    }
    this.once('lock', t, 3.2, () => {
      this.deps.fx.emit({ origin: [0, 34, 0.8], dir: [0, 0.4, 1], spread: 1, speed: [6, 16], count: 40,
        life: [0.5, 1.1], drag: 1.6, gravity: 9, palette: 'champagne', size: 1.1, trail: 0.2 }, 34);
    });
    if (t >= 4.2) {
      this.status = 'standing';
      this.t0 = -1;
      this.setBuild(999, 999);
      this.ignite(true, this.seed + 9);
    }
  }

  update(ctx: FrameContext): void {
    this.now = ctx.time;
    this.rubble.update(ctx);
    for (const [i, tw] of this.towers.entries()) {
      const on = (ctx.time + i * 0.8) % 1.6 < 0.3;
      for (const b of tw.beacons) b.visible = on;
      // the spire halo follows the tower's power and the rebuild line
      tw.halo.visible = tw.u.uBuildY.value > 81 && tw.u.uPower.value > 0.5;
    }
    this.bridgeU.uPower.value = this.towers[0]!.u.uPower.value;
    this.podiumRoofs.visible = !this.rubble.root.visible;
    if (this.status === 'collapsing' || this.status === 'collapsed') {
      if (this.t0 >= 0) this.updateCollapse(ctx.time - this.t0);
      if (ctx.time - this.t0 > 8) { this.status = 'collapsed'; this.t0 = -1; this.deps.setShakeFloor(0); }
      return;
    }
    if (this.status === 'rebuilding') { this.updateRebuild(ctx.time - this.t0); return; }

    const hp = this.hp;
    for (const tw of this.towers) {
      tw.hits.forEach((h, i) => { tw.u.uHits.value[i]!.w = Math.min(1, (ctx.time - h.born) / 0.3); });
      let power = 1;
      if (hp <= 50 && !ctx.reducedMotion) power = Math.sin(ctx.time * 23 + tw.side) * Math.sin(ctx.time * 7.3) > 0.55 ? 0.35 : 1;
      tw.u.uPower.value = power;
      // windows fail floor by floor from the top
      const target = hp <= 25 ? 30 + hp : 999;
      tw.u.uFailY.value = hp <= 25 ? Math.max(target, Math.min(tw.u.uFailY.value, 76) - ctx.dt * 9) : 999;
    }
    this.bridge.position.x = hp <= 50 && !ctx.reducedMotion ? Math.sin(ctx.time * 2.6) * 0.15 : 0;
    if (hp <= 70 && (this.smokeTimer -= ctx.dt) <= 0) {
      this.smokeTimer = 0.35;
      for (const tw of this.towers) {
        for (const h of tw.hits.slice(-2)) {
          this.deps.smoke.puff({ p: [tw.side * TOWER_X + Math.cos(h.azimuth) * radiusAt(h.y), h.y, Math.sin(h.azimuth) * radiusAt(h.y)], v: [0.8, 2.4, 0.8], life: 3.5, size: [0.8, 3.6], alpha: 0.3, warm: 0.4 });
        }
      }
      if (hp <= 25) {
        this.deps.fx.emit({ origin: [Math.sin(ctx.time * 11) * 5.5, 33.4, 0.5], dir: [0, -1, 0], spread: 0.6, speed: [2, 8], count: 8,
          life: [0.6, 1.2], drag: 0.8, gravity: 14, palette: 'ember', size: 1, trail: 0.2 }, Math.floor(ctx.time * 100));
        this.deps.shake(0.06);
      }
    }
  }

  setQuality(_t: QualityTier): void {}
  dispose(): void { disposeTree(this.root); }
}
