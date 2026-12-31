import '@fontsource-variable/cormorant/index.css';
import '@fontsource-variable/jost/index.css';
import '@fontsource-variable/noto-serif-tc/index.css';
import '@fontsource-variable/noto-sans-tc/index.css';
import '../styles/tokens.css';
import './grapes.css';

import { AudioEngine } from '../audio/AudioEngine';
import { createVerifier } from '../core/adminAuth';
import { ADMIN_PUBLIC_KEY } from '../core/adminKey';
import { createLiveSync, resolveRoomId, type LiveCommand } from '../core/liveSync';
import { createEventBus, type LocalEvents } from '../core/PartyEventBus';
import { defaultPrefs, defaultTarget } from '../core/prefs';
import { createGrapeTimer } from '../features/GrapeTimer';
import { S } from '../content/strings';
import { h } from '../ui/dom';

const G = S.grapes;
const $ = (id: string) => document.getElementById(id)!;
const bus = createEventBus();
const audio = new AudioEngine();
const timer = createGrapeTimer(bus, {
  play: (name, o) => audio.play(name, o),
  cancelBells: () => audio.cancelBells(),
  get now() { return audio.now; },
}, defaultPrefs().grapes);

let target = defaultTarget();
/** True until the target has been reached once, so opening the page after midnight does not start it. */
let armed = Date.now() < target;
let finished = false;

const orbs = Array.from({ length: 12 }, (_, i) => h('li', {}, String(i + 1)));
$('orbs').append(...orbs);
$('title').textContent = G.title;
$('safety').textContent = G.safety;

function paint({ index, prep, done }: LocalEvents['grapes:tick']): void {
  finished = done;
  orbs.forEach((orb, i) => { orb.className = done || i < index - 1 ? 'eaten' : i === index - 1 ? 'now' : ''; });
  if (done) {
    $('lead').textContent = '';
    $('big').textContent = '12 / 12';
    $('wish').textContent = G.done;
  } else if (index) {
    $('lead').textContent = '吃！';
    $('big').textContent = `第 ${index} 顆`;
    $('wish').textContent = G.wishes[index - 1]!;
  } else if (prep) {
    $('lead').textContent = '預備鐘';
    $('big').textContent = G.prep;
    $('wish').textContent = '';
  }
}
bus.on('grapes:tick', paint);

const two = (n: number) => String(n).padStart(2, '0');
function waiting(at: number): void {
  const left = Math.max(0, Math.ceil((target - at) / 1000));
  const days = Math.floor(left / 86400);
  $('lead').textContent = left ? '距離開吃' : '等主持人開始';
  $('big').textContent = `${days ? `${days}天 ` : ''}${two(Math.floor(left / 3600) % 24)}:${two(Math.floor(left / 60) % 60)}:${two(left % 60)}`;
  $('wish').textContent = '零點鐘聲一響，每一聲吃一顆';
}

function step(): void {
  const at = Date.now();
  if (armed && at >= target) {
    armed = false;
    timer.mode = 'spain';
    timer.start({ skipPrep: true });
  }
  if (timer.running) timer.update(at);
  else if (!finished) waiting(at);
}

/** Back to the countdown, optionally toward a new moment. */
function rearm(next = target): void {
  timer.reset();
  finished = false;
  target = next;
  armed = Date.now() < target;
  step();
}

function begin(mode: 'spain' | 'fast'): void {
  armed = false;
  finished = false;
  timer.mode = mode;
  timer.start();
}

function onCommand(cmd: LiveCommand): void {
  if (cmd.type === 'config') {
    if (cmd.targetTime && cmd.targetTime !== target) rearm(cmd.targetTime);
    return;
  }
  if (cmd.type !== 'show') return;
  if (cmd.action === 'grapes36' || cmd.action === 'celebrate') begin('spain');
  else if (cmd.action === 'grapes12') begin('fast');
  else if (cmd.action === 'rehearse10') rearm(Date.now() + 10_000);
  else if (cmd.action === 'grapesStop') { rearm(); armed = false; }
  else if (cmd.action === 'reset') rearm(defaultTarget());
}

// phones only allow sound after a tap; the same tap keeps the screen awake
const unlock = () => {
  void audio.unlock().then(() => { if (audio.unlocked) $('sound').hidden = true; });
  void navigator.wakeLock?.request('screen').catch(() => {});
};
$('sound').addEventListener('click', unlock);
$('try').addEventListener('click', () => { unlock(); begin('spain'); });

const live = createLiveSync(resolveRoomId(location.search), onCommand, { verify: createVerifier(ADMIN_PUBLIC_KEY), presence: 'viewer' });
live.onOnline((n) => {
  $('online').hidden = n === null;
  if (n !== null) $('online').textContent = S.online(n);
});

step();
setInterval(step, 100);
document.addEventListener('visibilitychange', step);
