import '@fontsource-variable/cormorant/index.css';
import '@fontsource-variable/jost/index.css';
import '@fontsource-variable/noto-serif-tc/index.css';
import '@fontsource-variable/noto-sans-tc/index.css';
import './styles/tokens.css';
import './styles/base.css';
import './styles/hud.css';
import './styles/panels.css';

import { createEventBus } from './core/PartyEventBus';
import { LocalAdapter } from './core/SyncAdapter';
import { createStateMachine } from './core/StateMachine';
import { Scheduler } from './core/Scheduler';
import { defaultPrefs, defaultTarget, loadPrefs, savePrefs, type KeyStore } from './core/prefs';
import { hashSeed, mulberry32, randomSeed } from './core/rng';
import { ClimaxDirector, CONCERT_DUCK, makeSpec, ShowRunner } from './core/ClimaxDirector';
import type { CameraShot, Phase, Vec3 } from './core/types';
import { AudioEngine } from './audio/AudioEngine';
import { DEFAULT_BPM, dropOffset, festivalRhythm, PRESET_BPM, type Bands } from './audio/rhythm';
import { createGrapeTimer } from './features/GrapeTimer';
import { YouTubeStage } from './features/YouTubeStage';
import { MultiStageScreens } from './features/MultiStageScreens';
import { createCommand, createLiveSync, resolveRoomId } from './core/liveSync';
import { createStageCommandHandler } from './core/liveRoomState';
import { createVerifier } from './core/adminAuth';
import { ADMIN_PUBLIC_KEY } from './core/adminKey';
import { Danmaku, type AmbientPhase } from './features/Danmaku';
import { Combo } from './features/Combo';
import { Confetti } from './features/Confetti';
import { createDeck, paletteFor } from './scene/fireworks/palettes';
import { SHELL_STYLE } from './scene/fireworks/acoustics';
import { createMagicCooldown, matchDanmakuMagic } from './features/danmakuMagic';
import type { ShellSpec } from './scene/types';
import { World } from './scene/World';
import { LANDMARK_IDS } from './scene/world/Skyline';
import { HudController, type HudActions } from './ui/HudController';
import { S } from './content/strings';
import { CLOCK_AT, isStaleAfterEncore, NEXT_BANNER, NEXT_HEADLINE, NEXT_MONOGRAM, NEXT_TARGET, NEXT_TITLE, SHOW_AT } from './core/encore';

function safeStorage(): KeyStore | null {
  try { return window.localStorage; } catch { return null; }
}

/** Opt-in by URL only: `?encore` previews the 00:30 show, `?encore=14` joins it 14 s in. */
const encoreParam = new URLSearchParams(location.search).get('encore');
const previewing = encoreParam !== null;
// a preview must not rewrite the saved title or target
const store = previewing ? null : safeStorage();
const prefs = loadPrefs(store);
// nothing on screen can change these any more, so a choice saved by an older build must not stick
prefs.targetTime = defaultTarget();
prefs.grapes = defaultPrefs().grapes;
/** `?demo=10` or `?t=10`: count down that many seconds once the visitor has entered. */
const query = new URLSearchParams(location.search);
const demoSeconds = Math.min(600, Math.max(0, Number(query.get('demo') ?? query.get('t')) || 0));
const persist = () => savePrefs(store, prefs);
const bus = createEventBus();
const adapter = new LocalAdapter();
void bus.attach(adapter);
/** The preview clock stands still just before the show until the visitor enters. */
let previewShift = previewing && encoreParam ? SHOW_AT + Number(encoreParam) * 1000 - Date.now() : 0;
let previewFrozen: number | null = previewing && !encoreParam ? SHOW_AT - 6000 : null;
const now = () => previewFrozen ?? Date.now() + adapter.clockOffset() + previewShift;
// arriving after 00:30 goes straight to the 2028 countdown, without a flash of last night's party
const arrivedAfterSwitch = now() >= CLOCK_AT;
if (arrivedAfterSwitch) Object.assign(prefs, { title: NEXT_TITLE, headline: NEXT_HEADLINE, targetTime: NEXT_TARGET });
const sm = createStateMachine(bus, {
  title: prefs.title, headline: prefs.headline, targetTime: prefs.targetTime, ytVideoId: prefs.ytVideoId,
}, { now });
const scheduler = new Scheduler();
const audio = new AudioEngine();
audio.muted = prefs.muted;
const grapes = createGrapeTimer(bus, {
  play: (name, o) => audio.play(name, o),
  cancelBells: () => audio.cancelBells(),
  get now() { return audio.now; },
}, prefs.grapes, now);
const yt = new YouTubeStage(bus, prefs.ytVideoId, scheduler);
yt.setMuted(prefs.muted);

const ui = document.getElementById('ui')!;
const canvas = document.getElementById('scene') as HTMLCanvasElement;
const danmaku = new Danmaku(scheduler.scope('danmaku'));
const confetti = new Confetti(ui);
const combo = new Combo();
ui.append(danmaku.el, combo.el);

const motion = matchMedia('(prefers-reduced-motion: reduce)');
/** Shells this client aimed at a tower: only their originator reports damage. */
const aimed = new WeakSet<ShellSpec>();

// ───────── 3D (the HUD still works without it) ─────────
let world: World | null = null;
try {
  world = new World(canvas, scheduler, {
    onLaunch: (s) => audio.play('launch', { at: audio.now + 0.02, pan: (s.from?.[0] ?? s.target[0] * 0.4) / 60, style: SHELL_STYLE[s.type] }),
    onBurst: (s) => {
      // the viewer stands on the far shore: farther bursts arrive later and duller
      const [x, y, z] = s.target;
      const metres = Math.hypot(x, y - 8, z - 176);
      const distance = Math.min(1, Math.max(0, (metres - 190) / 70));
      const pan = x / 90;
      const at = audio.now + Math.min(0.35, Math.max(0.1, (metres - 180) / 200));
      audio.play('explosion', { power: (s.mega ? 1.35 : 1) * (1 - distance * 0.25), pan, at, distance, style: SHELL_STYLE[s.type] });
      // shells with a second stage are heard breaking again when it happens
      const second = { kamuro: 0.7, palm: 1.8, crossette: 0.55, strobe: 2.1, mega: 1.5 }[s.type as string];
      if (second !== undefined) {
        audio.play('crackle', { at: at + second, pan, distance });
        if (s.type === 'strobe' || s.type === 'mega') audio.play('crackle', { at: at + second + 0.45, pan: -pan, distance });
      }
      bus.emit('shell:burst', { position: s.target, type: s.type, mega: s.mega });
      if (aimed.has(s)) bus.dispatch('tower:damage', World.damageFor(s));
    },
    onSplash: () => audio.play('explosion', { power: 1.4 }),
    onFlash: (a) => hud.flash(a),
    onFade: (o) => hud.setFade(o),
    onQuality: (tier) => { document.body.dataset.tier = tier; bus.emit('quality:changed', { tier }); },
  });
} catch (err) {
  console.warn('WebGL unavailable', err);
  document.body.classList.add('no-webgl');
}

const launch = (s: ShellSpec) => world?.launch(s);
const show = new ShowRunner({ launch, rockets: () => world?.rockets() ?? 0, choice: () => 'auto' }, scheduler.scope('show'), scheduler.scope('overdrive'));
const ignite = (seed: number) => world?.ignite(true, seed);

let volleys = 0;
/** One volley from every background tower, staggered a little. */
const landmarks = scheduler.scope('landmarks');
const allLandmarks = (seed: number) => LANDMARK_IDS.forEach((id, i) => {
  landmarks.after(i * 0.22, () => world?.landmarkVolley(id, (seed + i * 7919) >>> 0, 'show'));
});

const director = new ClimaxDirector({
  salvo: (n, mega, seed) => show.salvo(n, mega, seed),
  ignite,
  fanfare: () => audio.play('fanfare'),
  airhorn: () => audio.play('airhorn'),
  confetti: () => confetti.burst(true),
  overdrive: (on) => sm.setOverdrive(on),
  danmaku: (t) => danmaku.add(t, false),
  towersCamera: (s) => world?.camera.moveTo('collapse', s),
  towerStanding: () => sm.state.tower.status === 'standing',
  hit: (h) => sm.damage(h),
  grapesRunning: () => grapes.running,
  concertVolume: (vol, sec) => yt.setTargetVolume(vol, sec),
  landmarks: allLandmarks,
  rebuild: () => bus.dispatch('tower:rebuild', {}),
}, scheduler.scope('climax'), { toTowers: S.dmToTowers }, scheduler.scope('auto-rebuild'));

// ───────── user intents ─────────
const toggleMute = (muted = !audio.muted) => {
  audio.setMuted(muted);
  yt.setMuted(muted);
  prefs.muted = muted;
  persist();
};
const rehearse = (seconds = 10) => bus.dispatch('countdown:rehearse', { targetTime: now() + seconds * 1000 + 400 });

const actions: HudActions = {
  danmaku: (text) => {
    bus.dispatch('danmaku:send', { text });
    void live.publish(createCommand({ type: 'danmaku', text: text.slice(0, 240) }));
  },
  rehearse: () => rehearse(),
  mute: () => { void audio.unlock(); toggleMute(); },
  enter: () => {
    if (previewFrozen !== null) {
      previewShift = previewFrozen - Date.now();
      previewFrozen = null;
    }
    void audio.unlock();
    toggleMute(false);
    // inside the click, so the browser allows the concert to autoplay
    if (yt.mode === 'closed') {
      yt.load(prefs.ytVideoId);
      if (sm.state.phase === 'final10') yt.hideKeepAudio();
    }
    if (demoSeconds) rehearse(demoSeconds);
  },
};

const hud = new HudController({ bus, scheduler, sm, grapes, actions });
audio.onState = () => bus.emit('audio:state', { muted: audio.muted, edm: audio.edmPlaying });
audio.onBeat = (step, kick) => bus.emit('audio:beat', { step, kick });

const deck = createDeck(mulberry32(randomSeed()));
const fire = (target: Vec3, hitsTower: boolean, screen: { x: number; y: number }) => {
  const r = mulberry32(randomSeed());
  const count = combo.hit(screen.x, screen.y);
  bus.emit('combo:changed', { count });
  const party = sm.state.phase === 'celebrating';
  const type = party && count >= 5 && count % 3 === 0 ? 'mega' : deck();
  bus.dispatch('fx:launch', { type, palette: paletteFor(type, r), target, hitsTower });
  if (party && (count === 10 || count === 20)) {
    bus.dispatch('fx:confetti', { intense: true });
    bus.dispatch('danmaku:send', { text: S.dmCombo(count) });
  }
};
// holding a finger on a landmark repeats faster than a volley should
const landmarkTaps = createMagicCooldown(500);
world?.attachPointer(canvas, {
  fire,
  fireLandmark: (id) => { if (landmarkTaps.allow(id)) world?.landmarkVolley(id, randomSeed(), 'show'); },
});

// ───────── shared events → effects ─────────
bus.on('fx:launch', (p, m) => {
  const spec: ShellSpec = { ...p, seed: m.seed, mega: p.type === 'mega' };
  if (p.hitsTower && !m.remote) aimed.add(spec);
  launch(spec);
});
bus.on('fx:salvo', (p, m) => show.salvo(p.count, p.mega, m.seed));
bus.on('fx:brocade', (_p, m) => show.brocade(m.seed));
bus.on('fx:finale', (_p, m) => { show.finale(m.seed); confetti.burst(true); });
bus.on('fx:confetti', (p) => confetti.burst(p.intense));
bus.on('fx:airhorn', () => { if (!grapes.running) audio.play('airhorn'); });
bus.on('tower:ignite', (_p, m) => ignite(m.seed));
const barrage = scheduler.scope('barrage');
bus.on('tower:barrage', (_p, m) => {
  const r = mulberry32(m.seed);
  for (let i = 0; i < 6; i++) {
    const side = i % 2 ? 1 : -1;
    const spec = makeSpec(r, 'chrysanthemum', [side * 10.4 + (r() - 0.5) * 4, 24 + r() * 40, 4.6], { hitsTower: true });
    if (!m.remote) aimed.add(spec);
    barrage.after(i * 0.45, () => launch(spec));
  }
});
const magic = scheduler.scope('magic');
const magicCooldown = createMagicCooldown();
/** Celebratory words in a danmaku set the sky off. */
function danmakuMagic(text: string, seed: number, remote: boolean): void {
  const effect = matchDanmakuMagic(text);
  if (!effect || sm.state.phase === 'final10' || !magicCooldown.allow(effect.label)) return;
  const r = mulberry32(seed);
  if (effect.kind === 'towerIgnite') { world?.ignite(effect.intense, seed); return; }
  const barraging = effect.kind === 'towerBarrage';
  if (barraging && sm.state.tower.status !== 'standing') return;
  for (let i = 0; i < effect.count; i++) {
    const spread = effect.count === 1 ? 0 : -48 + (96 * i) / (effect.count - 1);
    const spec = effect.kind === 'salvo'
      ? makeSpec(r, effect.shell, [spread + (r() - 0.5) * 8, 68 + r() * 34, -40 + r() * 20], { palette: effect.palette })
      : makeSpec(r, 'chrysanthemum', [(i % 2 ? 1 : -1) * 10.4 + (r() - 0.5) * 4, 28 + r() * 34, 4.6], { hitsTower: true });
    if (barraging && !remote) aimed.add(spec);
    magic.after(i * 0.3, () => launch(spec));
  }
}
bus.on('danmaku:send', (p, m) => {
  const clean = p.text.slice(0, 240);
  danmaku.add(clean, !m.remote);
  danmakuMagic(clean, m.seed, m.remote);
});
bus.on('yt:load', ({ videoId }) => {
  prefs.ytVideoId = videoId;
  persist();
  audio.stopEdm();
  yt.load(videoId);
});
bus.on('config:apply', (c) => {
  danmaku.nextYear = c.targetTime === NEXT_TARGET;
  Object.assign(prefs, c);
  persist();
  const videoChanged = c.ytVideoId !== yt.videoId;
  yt.videoId = c.ytVideoId;
  if (yt.mode !== 'closed' && videoChanged) yt.load(c.ytVideoId);
  world?.stage.setBannerText(c.targetTime === NEXT_TARGET ? NEXT_BANNER : S.banner);
});

// ───────── derived state ─────────
// declared before sm.start(), which fires phase:changed for anyone arriving after midnight
const bpm = () => PRESET_BPM[yt.videoId] ?? DEFAULT_BPM;
let phraseStart = performance.now() / 1000;

const SHOT: Record<Phase, CameraShot> = { countdown: 'countdown', final10: 'final10', celebrating: 'celebrating' };
const ambient = scheduler.scope('ambient');

const shimmer = () => {
  ambient.after(24 + Math.random() * 8, () => {
    world?.ignite(false, randomSeed());
    shimmer();
  });
};

/** While the party runs, the three background towers take turns. */
const skylineShow = () => {
  ambient.after(sm.state.overdrive ? 1.1 : 2.4, () => {
    world?.landmarkVolley(LANDMARK_IDS[volleys % LANDMARK_IDS.length]!, randomSeed(), 'show');
    volleys++;
    skylineShow();
  });
};

/** Organic, phase-aware crowd danmaku loop with an immediate staggered opening wave. */
const startAmbientDanmaku = (phase: AmbientPhase, initialDelay: number, openingBurst: number) => {
  const next = () => {
    const { minInterval, maxInterval } = danmaku.cadence(phase);
    const gap = minInterval + Math.random() * (maxInterval - minInterval);
    ambient.after(gap, () => {
      danmaku.addAmbient(phase);
      next();
    });
  };
  let cursor = initialDelay;
  for (let i = 0; i < openingBurst; i++) {
    ambient.after(cursor, () => danmaku.addAmbient(phase));
    cursor += 0.45 + Math.random() * 0.4;
  }
  ambient.after(cursor, next);
};

const dmBar = scheduler.scope('dm-bar');
bus.on('phase:changed', ({ from, to, late }) => {
  ambient.cancel();
  // the input steps out for the countdown's last ten seconds and returns four seconds after midnight
  dmBar.cancel();
  if (to === 'final10') document.body.classList.add('dm-hold');
  else if (to === 'celebrating' && from === 'final10' && !late) dmBar.after(4, () => document.body.classList.remove('dm-hold'));
  else document.body.classList.remove('dm-hold');
  if (to !== 'celebrating') landmarks.cancel();
  danmaku.paused = to === 'final10';
  if (to === 'final10') danmaku.clear();
  else danmaku.phase = to;
  if (from !== null && from !== 'countdown' && to !== 'celebrating') {
    director.cancel();
    barrage.cancel();
    magic.cancel();
    magicCooldown.reset();
    sm.setOverdrive(false);
    world?.clearEffects();
    confetti.clear();
    danmaku.clear();
    if (grapes.running) grapes.reset();
  }
  // the climax director ducks and restores on its own; a late join has missed that window
  if (to === 'countdown') yt.setTargetVolume(100, CONCERT_DUCK.down);
  else if (to === 'final10') yt.setTargetVolume(CONCERT_DUCK.level, CONCERT_DUCK.down);
  else if (late) yt.setTargetVolume(100, CONCERT_DUCK.up);
  // the screen stays dark for the last ten seconds, then the concert comes back on by itself
  if (to === 'final10') {
    yt.hideKeepAudio();
    screens.setWingVisibility(false);
  } else if (to === 'countdown' || late) {
    if (yt.mode === 'audioOnly') yt.show();
    screens.setWingVisibility(true);
  } else {
    ambient.after(6.5, () => {
      if (yt.mode === 'audioOnly') yt.show();
      screens.setWingVisibility(true);
    });
  }
  if (to === 'celebrating') {
    // midnight lands on the drop
    phraseStart = performance.now() / 1000 - dropOffset(bpm());
    skylineShow();
  }
  if (to === 'countdown') {
    if (from === 'celebrating') grapes.reset();
    world?.camera.moveTo('countdown', 1.6);
    shimmer();
    startAmbientDanmaku('countdown', 0.6, 2);
  } else if (to === 'final10') {
    world?.camera.moveTo('final10', world.camera.shot === 'approach' ? 0.4 : 1.4);
  } else {
    if (late) {
      world?.camera.cut('celebrating');
    } else {
      director.cancel();
      sm.setOverdrive(false);
      if (grapes.auto && !grapes.running) grapes.start({ skipPrep: true, at: sm.state.targetTime });
      world?.camera.moveTo('celebrating', 1.6);
      director.start(hashSeed(sm.state.targetTime));
    }
    startAmbientDanmaku('celebrating', late ? 0.4 : 1.1, late ? 3 : 4);
  }
});
bus.on('countdown:tick', ({ totalSec }) => {
  if (sm.state.phase === 'countdown' && totalSec <= 16 && totalSec > 10 && world?.camera.shot === 'countdown') {
    world.camera.moveTo('approach', Math.max(1, (sm.state.targetTime - now()) / 1000 - 10));
  }
});
bus.on('countdown:second', ({ sec }) => {
  audio.duck(6, 1.1);
  audio.play('heartbeat');
  audio.play('tick', { sec });
  world?.ignite(false, randomSeed());
  world?.landmarkVolley(LANDMARK_IDS[sec % LANDMARK_IDS.length]!, randomSeed(), 'preheat');
  if (sec <= 5) world?.burst({ type: 'saturn', palette: 'champagne', target: [0, 108, -40], seed: sec, mega: false, hitsTower: false });
});
bus.on('tower:hit', ({ hit, hp }) => {
  world?.hit(hit, hp);
  audio.play('explosion', { power: 1.2, pan: hit.side === 'L' ? -0.3 : 0.3 });
  if (hp <= 50 && hp + hit.amount > 50) danmaku.add(S.dmBridge, false);
});
bus.on('tower:status', ({ status }) => {
  director.towerStatus(status);
  if (status === 'collapsing') audio.play('collapse');
  if (status === 'rebuilding') audio.play('rebuild');
  if (status === 'collapsed') { audio.play('explosion', { power: 1.4 }); confetti.burst(true); }
  world?.setTowerStatus(status, hashSeed(sm.state.targetTime, 7), SHOT[sm.state.phase]);
});
bus.on('ui:overdrive', ({ on }) => {
  show.setOverdrive(on, ignite, randomSeed());
  danmaku.overdrive = on;
  if (world) world.stage.lights.overdrive = on;
});
bus.on('ui:zen', ({ on }) => { if (world) world.camera.zen = on; });
// without WebGL there is no 3D screen, so the player floats over the backdrop
if (world) world.mountScreen(yt.screen);
else document.body.append(yt.screen);
const screens = new MultiStageScreens(yt, {
  onCenterVideo: (id) => { prefs.ytVideoId = id; persist(); },
  onApply: () => world?.stage.setVideoShowing(yt.mode === 'visible' && !screens.centerIsEq),
});
if (world) screens.mount(world);

bus.on('yt:mode', ({ mode }) => {
  if (mode !== 'closed') audio.stopEdm();
  world?.stage.setVideoAccent(mode !== 'closed');
  world?.stage.setVideoShowing(mode === 'visible' && !screens.centerIsEq);
});
bus.on('grapes:tick', ({ done, index }) => {
  audio.bellPriority = grapes.running;
  if (index) audio.duck(5, 1.5);
  if (done) {
    confetti.burst(true);
    danmaku.add(S.grapes.done, false);
  }
});

// ───────── start ─────────
const resize = () => {
  // CSS pixels only: prefer live viewport size so slow mobile CSS never locks canvas to 300x150
  const w = Math.round(canvas.clientWidth || window.visualViewport?.width || innerWidth);
  const h = Math.round(canvas.clientHeight || window.visualViewport?.height || innerHeight);
  world?.resize(w, h);
  world?.stage.setBannerVisible(!(w < 720 || h > w));
};
addEventListener('resize', resize);
window.visualViewport?.addEventListener('resize', resize);
if (typeof ResizeObserver !== 'undefined') new ResizeObserver(resize).observe(canvas);
const reduced = () => { hud.setReducedMotion(motion.matches); danmaku.reducedMotion = motion.matches; };
motion.addEventListener('change', reduced);

hud.mount(ui);
reduced();
resize();
world?.stage.setBannerText(arrivedAfterSwitch ? NEXT_BANNER : S.banner);
if (arrivedAfterSwitch) {
  danmaku.nextYear = true;
  document.title = NEXT_TITLE;
  const mono = ui.querySelector('.mono');
  if (mono) mono.textContent = NEXT_MONOGRAM;
}
sm.start();

// ───────── live cross-device director sync (admin.html -> all viewers) ─────────
const onLiveCommand = createStageCommandHandler({
  applyScreens: (state) => screens.applyState(state),
  applyDanmaku: (text, pinned) => {
    const clean = text.slice(0, 240);
    // the last ten seconds stay clear; otherwise a friend's line is never crowded out by ambient ones
    // pinned lines carry the host's signature, so the host may post any picture
    if (pinned) danmaku.add(clean, true, false, true);
    else if (!danmaku.paused) danmaku.add(clean, false, true);
    danmakuMagic(clean, randomSeed(), true);
  },
  applyConfig: (patch) => {
    bus.dispatch('config:apply', {
      title: patch.title ?? sm.state.title,
      headline: patch.headline ?? sm.state.headline,
      targetTime: patch.targetTime ?? sm.state.targetTime,
      ytVideoId: yt.videoId,
    });
  },
  rehearse: (targetTime) => bus.dispatch('countdown:rehearse', { targetTime }),
  celebrate: (at) => bus.dispatch('countdown:celebrate', { at }),
  reset: (targetTime) => bus.dispatch('countdown:reset', { targetTime }),
  setOverdrive: (on) => sm.setOverdrive(on),
  triggerFx: (action) => {
    switch (action) {
      case 'salvo': bus.dispatch('fx:salvo', { count: 7, mega: false }); break;
      case 'landmarks': allLandmarks(randomSeed()); break;
      case 'sparks': bus.dispatch('tower:ignite', {}); break;
      case 'bombKlcc': bus.dispatch('tower:barrage', {}); break;
      case 'rebuildKlcc': bus.dispatch('tower:rebuild', {}); break;
    }
  },
  defaultTarget: () => (now() >= SHOW_AT ? NEXT_TARGET : defaultTarget()),
  getState: () => ({ phase: sm.state.phase, targetTime: sm.state.targetTime, towerStatus: sm.state.tower.status }),
});
// typed danmaku in a preview must not reach real visitors
const live = createLiveSync(previewing ? `encore-preview-${randomSeed()}` : resolveRoomId(location.search), (cmd, meta) => {
  if (!isStaleAfterEncore(cmd, now())) onLiveCommand(cmd, meta);
}, {
  verify: createVerifier(ADMIN_PUBLIC_KEY), presence: 'viewer',
});
const onlineBadge = document.createElement('p');
onlineBadge.className = 'online';
onlineBadge.hidden = true;
ui.append(onlineBadge);
live.onOnline((n) => {
  onlineBadge.hidden = n === null;
  if (n !== null) onlineBadge.textContent = S.online(n);
});

/**
 * What the light show dances to. Our own sound is measured; the cross-origin YouTube player cannot
 * be, so while it plays a simulated track at the preset's tempo stands in. The louder of the two wins.
 */
function rhythm(): Bands {
  const t = performance.now() / 1000;
  const phase = sm.state.phase;
  let b: Bands;
  if (phase === 'final10') {
    // the heartbeat: one hit on every second
    const left = (sm.state.targetTime - now()) / 1000;
    const hit = (((left % 1) + 1) % 1) ** 3;
    b = { bass: hit, mid: 0.2 + 0.3 * hit, high: 0.3 * hit, beat: hit };
  } else if (yt.mode !== 'closed' || phase === 'celebrating') {
    b = festivalRhythm(t - phraseStart, bpm());
  } else {
    const swell = 0.12 + 0.08 * Math.sin(t / 0.9);
    b = { bass: 0, mid: swell, high: 0, beat: swell };
  }
  const real = audio.bands();
  if (!real) return b;
  return { bass: Math.max(b.bass, real.bass), mid: Math.max(b.mid, real.mid), high: Math.max(b.high, real.high), beat: Math.max(b.beat, real.bass) };
}

let encore: { update(at: number): void } | null = null;
if (previewing || !arrivedAfterSwitch) {
  void import('./features/Encore').then(({ createEncore }) => {
    encore = createEncore({
      root: ui, bus, sm, audio, yt, world, show, director, ignite, now,
      landmarks: allLandmarks, confetti: () => confetti.burst(true),
    });
  });
}

const step = () => {
  const at = now();
  sm.evaluate(at);
  encore?.update(at);
  scheduler.update();
  grapes.update(at);
};
setInterval(step, 100);
document.addEventListener('visibilitychange', step);

world?.start(() => {
  step();
  return { phase: sm.state.phase, ...rhythm(), reducedMotion: motion.matches, msToZero: sm.state.targetTime - now(), fft: audio.fft() };
});
