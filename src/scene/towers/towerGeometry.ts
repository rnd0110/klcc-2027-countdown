import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Plan section: an 8-point star with a semicircular lobe in each inner corner. */
export function profile(R: number, arc = 5): [number, number][] {
  const p: [number, number][] = [];
  const n = R * 0.7654;
  const c = Math.PI / 4;
  for (let i = 0; i < 8; i++) {
    const a = i * c;
    p.push([Math.cos(a) * R, Math.sin(a) * R]);
    const m = a + c / 2;
    const br = R * 0.17;
    for (let j = 0; j <= arc; j++) {
      const t = -Math.PI / 2 + (Math.PI * j) / arc;
      const u = n + Math.cos(t) * br;
      const v = Math.sin(t) * br;
      p.push([Math.cos(m) * u - Math.sin(m) * v, Math.sin(m) * u + Math.cos(m) * v]);
    }
  }
  return p;
}

/** Lofts the section from radius R0 at y0 to R1 at y1, with a top cap. `jag` breaks the top edge. */
export function loft(R0: number, R1: number, y0: number, y1: number, jag?: () => number): THREE.BufferGeometry {
  const a = profile(R0);
  const b = profile(R1);
  const n = a.length;
  const tops = b.map(() => y1 + (jag ? jag() : 0));
  const P: number[] = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const [ax, az] = a[i]!;
    const [bx, bz] = b[i]!;
    const [cx, cz] = b[j]!;
    const [dx, dz] = a[j]!;
    const hi = tops[i]!;
    const hj = tops[j]!;
    P.push(ax, y0, az, bx, hi, bz, cx, hj, cz, ax, y0, az, cx, hj, cz, dx, y0, dz);
    P.push(0, y1, 0, cx, hj, cz, bx, hi, bz);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.computeVertexNormals();
  return g;
}

/**
 * The five strictly vertical stages of floors 1–88 (5 m per unit), stepping in at floors 60, 73, 82,
 * 85 and 88.
 */
export const TIERS: [y0: number, y1: number, r0: number, r1: number][] = [
  [0, 51, 4.9, 4.9],
  [51, 61.5, 4.25, 4.25],
  [61.5, 69, 3.5, 3.5],
  [69, 72.4, 2.65, 2.65],
  [72.4, 75.6, 1.95, 1.95],
];
/** The domed crown above floor 88, then the mast. */
export const CROWN = { y0: TIERS[4]![1], y1: 79.2, r0: TIERS[4]![3], r1: 0.72 };
/** Radius of the convex ribbed dome, `t` running 0 (base) to 1 (mast foot). */
export const crownRadius = (t: number): number => CROWN.r1 + (CROWN.r0 - CROWN.r1) * Math.max(0, 1 - t ** 2.2) ** 0.75;
/** Tower radius at a height, for effects that start on the cladding. */
export const radiusAt = (y: number): number => (TIERS.find((t) => y < t[1]) ?? TIERS[TIERS.length - 1]!)[2];
export const TOWER_X = 10.4;
export const ANNEX_X = 5.2;
export const SPIRE_Y = 91;

/**
 * The steelwork of one tier: fluted columns on the eight star points and eight lobe crests, and a
 * protruding sunshade ring every few floors.
 */
export function ribbing(R0: number, R1: number, y0: number, y1: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const height = y1 - y0;
  for (let i = 0; i < 16; i++) {
    const a = (i * Math.PI) / 8;
    // the lobe crest stands just inside the star point
    const reach = i % 2 ? 0.7654 + 0.17 : 1;
    const width = i % 2 ? 0.11 : 0.18;
    const box = new THREE.BoxGeometry(width, height, width).toNonIndexed();
    box.deleteAttribute('uv');
    box.rotateY(-a);
    const r = ((R0 + R1) / 2) * reach + 0.05;
    box.translate(Math.cos(a) * r, y0 + height / 2, Math.sin(a) * r);
    parts.push(box);
  }
  for (let y = y0 + (y0 === 0 ? 5.1 : 1.7); y < y1 - 0.6; y += 2.55) {
    const R = R0 + ((R1 - R0) * (y - y0)) / height;
    parts.push(loft(R + 0.13, R + 0.13, y, y + 0.08));
  }
  const merged = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return merged;
}

/** A setback: two thin projecting stainless ledges and a small finial on each of the eight points. */
export function cornice(R: number, y: number): THREE.BufferGeometry {
  const parts = [loft(R + 0.14, R + 0.14, y - 0.55, y - 0.38), loft(R + 0.28, R + 0.28, y - 0.2, y + 0.03)];
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const cone = new THREE.ConeGeometry(0.13, 1.15, 6).toNonIndexed();
    cone.deleteAttribute('uv');
    cone.translate(Math.cos(a) * (R + 0.12), y + 0.55, Math.sin(a) * (R + 0.12));
    parts.push(cone);
  }
  const merged = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return merged;
}
