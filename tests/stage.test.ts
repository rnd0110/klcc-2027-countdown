import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { buildPerformers } from '../src/scene/stage/Performers';
import { DECK, HEADER_Y, SCREEN, SPARK_EMITTERS, WING } from '../src/scene/stage/layout';
import { createSparkShow, type ShowInput } from '../src/scene/stage/sparkShow';

/** The most a performer rises on a full beat (ConcertStage.update). */
const BOB = 0.22 * 1.4;
const bottom = SCREEN.y - SCREEN.h / 2;

describe('mainstage layout', () => {
  it('keeps every performer below the centre screen, even on a beat', () => {
    for (const p of buildPerformers()) {
      p.updateMatrixWorld(true);
      // solid silhouettes only: the additive haze behind them is meant to glow up the wall
      const solid = p.children.slice(1).map((c) => new THREE.Box3().setFromObject(c).max.y);
      expect(Math.max(...solid) + BOB).toBeLessThan(bottom - 1.5);
    }
  });

  it('fits the 16:9 video and keeps the header above it', () => {
    expect((SCREEN.h * 16) / 9).toBeLessThanOrEqual(SCREEN.w);
    expect(SCREEN.y + SCREEN.h / 2).toBeLessThan(HEADER_Y);
  });

  it('puts the wing screens outside the centre wall', () => {
    expect(WING.x - (WING.w / 2) * Math.cos(WING.yaw)).toBeGreaterThan(SCREEN.w / 2 + 1);
  });

  it('places eight lip emitters on the deck and two on the truss', () => {
    expect(SPARK_EMITTERS.slice(0, 8).map((p) => p[0])).toEqual([-18, -12, -6, -2, 2, 6, 12, 18]);
    expect(SPARK_EMITTERS.slice(0, 8).every(([x, , z]) => Math.abs(x) < DECK.width / 2 && z < DECK.z + DECK.depth / 2)).toBe(true);
    expect(SPARK_EMITTERS).toHaveLength(10);
  });
});

describe('sparkular choreography', () => {
  const base: ShowInput = { time: 0, phase: 'countdown', hot: false, bass: 0, reducedMotion: false };

  it('stays rare before midnight: one short burst per big drop, 14s apart at most', () => {
    const show = createSparkShow();
    let bursts = 0;
    for (let t = 0; t < 56; t += 0.25) {
      const jets = show.cues({ ...base, time: t, bass: t % 0.5 ? 0 : 1 });
      if (jets.length) bursts++;
      for (const j of jets) {
        expect(j.height).toBeGreaterThanOrEqual(7);
        expect(j.height).toBeLessThanOrEqual(10);
      }
    }
    expect(bursts).toBe(4);
  });

  it('opens midnight with a full wall and keeps firing waves', () => {
    const show = createSparkShow();
    const first = show.cues({ ...base, time: 1, phase: 'celebrating', hot: true });
    expect(first.filter((j) => j.emitter < 8)).toHaveLength(8);
    let cues = 0;
    for (let t = 1.1; t < 31; t += 0.1) {
      const jets = show.cues({ ...base, time: t, phase: 'celebrating', hot: true });
      if (jets.length) cues++;
      for (const j of jets.filter((x) => x.emitter < 8)) {
        expect(j.height).toBeGreaterThanOrEqual(10);
        expect(j.height).toBeLessThanOrEqual(15);
      }
    }
    expect(cues).toBeGreaterThan(14);
  });

  it('is silent under reduced motion', () => {
    expect(createSparkShow().cues({ ...base, hot: true, reducedMotion: true })).toEqual([]);
  });
});
