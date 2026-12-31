import '../styles/encore.css';
import { h } from '../ui/dom';
import { createCueRunner, NEXT_BANNER, NEXT_HEADLINE, NEXT_MONOGRAM, NEXT_TARGET, NEXT_TITLE, type Cue } from '../core/encore';
import { burstInto, digitPoints, flyIn, melt, relight } from '../scene/fireworks/sparkText';
import type { AudioEngine } from '../audio/AudioEngine';
import type { PartyEventBus } from '../core/PartyEventBus';
import type { StateMachine } from '../core/StateMachine';
import type { ClimaxDirector, ShowRunner } from '../core/ClimaxDirector';
import type { Vec3 } from '../core/types';
import type { World } from '../scene/World';
import type { YouTubeStage } from './YouTubeStage';

export interface EncoreDeps {
  root: HTMLElement;
  bus: PartyEventBus;
  sm: StateMachine;
  audio: AudioEngine;
  yt: YouTubeStage;
  world: World | null;
  show: ShowRunner;
  director: ClimaxDirector;
  ignite(seed: number): void;
  landmarks(seed: number): void;
  confetti(): void;
  now(): number;
}

export function createEncore(d: EncoreDeps) {
  const { world, sm, audio, yt } = d;
  const black = h('div', { class: 'encore-black' });
  const line = h('p', { class: 'encore-line', role: 'status' });
  const roll = h('div', { class: 'encore-roll', hidden: true });
  const digits = ['天', '時', '分', '秒'].map((label) => {
    const value = h('b', {}, '000');
    roll.append(h('div', {}, value, h('span', {}, label)));
    return value;
  });
  let timers: number[] = [];
  let started = false;
  let cancelled = false;

  const after = (sec: number, fn: () => void) => { timers.push(window.setTimeout(fn, sec * 1000)); };
  const say = (text: string, seconds: number, big = false) => {
    line.textContent = text;
    line.classList.toggle('is-big', big);
    line.animate(
      [{ opacity: 0, transform: 'scale(.94)' }, { opacity: 1, transform: 'none', offset: 0.18 }, { opacity: 1, transform: 'scale(1.02)', offset: 0.82 }, { opacity: 0, transform: 'scale(1.04)' }],
      { duration: seconds * 1000, easing: 'ease-out' });
  };
  const dark = (on: boolean) => {
    black.classList.toggle('is-on', on);
    document.body.classList.toggle('encore-dark', on);
  };

  /** Portrait phones see a much narrower slice of the sky. */
  const shape = () => {
    const portrait = innerHeight > innerWidth;
    return digitPoints('2027', [0, portrait ? 106 : 112, -20], portrait ? 68 : 112);
  };
  let points: Vec3[][] = [];
  const hold = (which: number[], times: number) => {
    for (let i = 0; i < times; i++) after(i * 0.75, () => world?.stream(which.flatMap((n) => relight(points[n]!))));
  };

  const switchTo2028 = () => {
    if (sm.state.targetTime !== NEXT_TARGET) {
      d.bus.dispatch('config:apply', { title: NEXT_TITLE, headline: NEXT_HEADLINE, targetTime: NEXT_TARGET, ytVideoId: yt.videoId });
    }
    document.title = NEXT_TITLE;
    const mono = d.root.querySelector('.mono');
    if (mono) mono.textContent = NEXT_MONOGRAM;
    world?.stage.setBannerText(NEXT_BANNER);
  };

  const rollClock = (seconds: number) => {
    const left = Math.max(0, Math.round((NEXT_TARGET - d.now()) / 1000) - 1);
    const final = [Math.floor(left / 86400), Math.floor(left / 3600) % 24, Math.floor(left / 60) % 60, left % 60];
    const width = [3, 2, 2, 2];
    const t0 = performance.now();
    roll.hidden = false;
    roll.classList.remove('is-locked');
    const frame = () => {
      if (cancelled || roll.hidden) return;
      const f = Math.min(1, (performance.now() - t0) / (seconds * 1000));
      const eased = 1 - (1 - f) ** 3;
      digits.forEach((el, i) => { el.textContent = String(Math.round(final[i]! * eased)).padStart(width[i]!, '0'); });
      if (f < 1) requestAnimationFrame(frame);
      else {
        roll.classList.add('is-locked');
        audio.play('bell', { last: true });
      }
    };
    frame();
  };

  const state = (t: number, run: () => void): Cue => ({ t, kind: 'state', run });
  const moment = (t: number, run: () => void): Cue => ({ t, kind: 'moment', run });

  const cues: Cue[] = [
    state(0, () => {
      started = true;
      points = shape(); // someone joining mid-show never runs the cue that draws them
      d.root.append(black, line, roll);
      document.body.classList.add('encore');
    }),
    // 熄燈
    moment(0, () => { dark(true); yt.setTargetVolume(18, 1.5); say('2027，謝謝你還在這裡', 3.4); }),
    state(1, () => { d.director.cancel(); switchTo2028(); }),
    ...[1.2, 2.2, 3.2].map((t) => moment(t, () => audio.play('heartbeat'))),
    // 雙塔重生
    moment(3.6, () => {
      world?.setTowerStatus('rebuilding', 2028, 'countdown');
      audio.play('rebuild');
      say('雙塔，再次點亮', 4);
    }),
    moment(4.2, () => dark(false)),
    state(4.3, () => dark(false)),
    state(8, () => { if (sm.state.tower.status === 'standing') world?.setTowerStatus('standing', 2028, 'countdown'); }),
    // 環城接力
    moment(8.5, () => world?.landmarkVolley('klTower', 11, 'show')),
    moment(9.2, () => world?.landmarkVolley('exchange106', 12, 'show')),
    moment(9.9, () => world?.landmarkVolley('merdeka118', 13, 'show')),
    moment(10.6, () => d.landmarks(2028)),
    // 改寫年份
    moment(13, () => {
      points = shape();
      world?.camera.moveTo('celebrating', 2);
      points.forEach((p, i) => after(i * 0.22, () => { world?.stream(flyIn([0, 40, -20], p)); audio.play('crackle'); }));
      after(1.6, () => hold([0, 1, 2, 3], 3));
    }),
    moment(16.5, () => {
      hold([0, 1, 2], 7);
      world?.stream(melt(points[3] ?? []));
      audio.play('crackle');
      say('改寫年份', 2.4);
    }),
    moment(18.4, () => {
      const eight = digitPoints('2028', [0, innerHeight > innerWidth ? 106 : 112, -20], innerHeight > innerWidth ? 68 : 112)[3]!;
      const centre: Vec3 = [eight.reduce((s, p) => s + p[0], 0) / eight.length, eight.reduce((s, p) => s + p[1], 0) / eight.length, -20];
      world?.stream(burstInto(centre, eight));
      points[3] = eight;
      audio.play('explosion', { power: 1.4 });
      world?.camera.shake(0.35);
      after(0.9, () => hold([3], 3));
    }),
    // 全城引爆
    moment(21.5, () => {
      sm.setOverdrive(true);
      d.show.salvo(7, true, 2028);
      d.ignite(2028);
      d.landmarks(31);
      d.confetti();
      audio.play('fanfare');
      say('下一站 2028', 4, true);
    }),
    moment(22, () => audio.play('airhorn')),
    moment(24.5, () => { d.show.finale(2029); d.confetti(); }),
    // 落鐘
    state(27.5, () => sm.setOverdrive(false)),
    moment(27.5, () => {
      d.show.brocade(2030);
      world?.camera.moveTo('countdown', 3);
      yt.setTargetVolume(100, 6);
    }),
    state(28.5, () => rollClock(3.3)),
    moment(28.8, () => say('2028 倒數，正式開始', 3.2)),
  ];

  const clear = () => {
    timers.forEach(clearTimeout);
    timers = [];
    dark(false);
    document.body.classList.remove('encore');
    black.remove();
    line.remove();
    roll.hidden = true;
    roll.remove();
  };
  const runner = createCueRunner(cues, clear);

  d.bus.on('phase:changed', ({ to }) => {
    // someone rehearsed or celebrated over the top of the show
    if (started && !runner.done && to !== 'countdown' && sm.state.targetTime !== NEXT_TARGET) {
      cancelled = true;
      runner.cancel();
      sm.setOverdrive(false);
      yt.setTargetVolume(100, 1);
      clear();
    }
  });

  return { update: (at: number) => runner.update(at) };
}
