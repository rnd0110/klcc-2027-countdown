import { NEXT_HEADLINE, NEXT_TARGET, NEXT_TITLE, SHOW_AT } from '../core/encore';
import '@fontsource-variable/cormorant/index.css';
import '@fontsource-variable/jost/index.css';
import '@fontsource-variable/noto-serif-tc/index.css';
import '@fontsource-variable/noto-sans-tc/index.css';
import '../styles/tokens.css';
import './admin.css';

import { createVerifier, unlockSigner, type Sign } from '../core/adminAuth';
import { ADMIN_PRIVATE_KEY, ADMIN_PUBLIC_KEY } from '../core/adminKey';
import { S } from '../content/strings';
import {
  createCommand, createLiveSync, isImageUrl, resolveRoomId,
  type LiveCommand, type LiveCommandBody, type LiveSyncChannel, type ScreenSlot, type ScreenSource, type ShowAction, type StageScreensState,
} from '../core/liveSync';
import { defaultScreens, effectiveSources, POSTER_PRESETS, resolveImageUrl } from '../features/MultiStageScreens';
import { extractYouTubeId } from '../features/youtubeId';
import { defaultPrefs } from '../core/prefs';
import { h } from '../ui/dom';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const SLOTS: [ScreenSlot, string][] = [['left', '左副屏'], ['center', '中央主屏'], ['right', '右副屏']];
const KINDS: [ScreenSource['kind'], string][] = [['youtube', 'YouTube 影片/直播'], ['eq', '3D 音樂頻譜 (EQ)'], ['image', '圖片 / GIF 海報']];
const EMOJI = ['🎉', '🎆', '🥂', '✨', '🔥', '❤️', '🎊', '(ﾉ◕ヮ◕)ﾉ*:･ﾟ✧', '٩(◕‿◕)۶'];
const defaultVideo = S.ytPresets[0]![0];

/** What the host is editing per screen. All three inputs are kept while switching source type. */
interface Draft { kind: ScreenSource['kind']; video: string; image: string }
const toDraft = (s: ScreenSource): Draft => ({
  kind: s.kind,
  video: s.kind === 'youtube' ? s.videoId : defaultVideo,
  image: s.kind === 'image' ? s.url : POSTER_PRESETS[0]![0],
});

let mode: StageScreensState['mode'] = 'sync';
const drafts = {} as Record<ScreenSlot, Draft>;
const loadState = (s: StageScreensState) => {
  mode = s.mode;
  for (const [slot] of SLOTS) drafts[slot] = toDraft(s[slot]);
};
loadState({ ...defaultScreens(defaultVideo), mode: 'sync' });

// ───────── feedback ─────────
let toastTimer = 0;
function toast(text: string, bad = false): void {
  const el = $('toast');
  el.textContent = text;
  el.className = bad ? 'show bad' : 'show';
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => { el.className = ''; }, 3200);
}

// ───────── screens ─────────
/** The source a draft stands for, or null when its address is not usable. */
function toSource(d: Draft): ScreenSource | null {
  if (d.kind === 'eq') return { kind: 'eq' };
  if (d.kind === 'youtube') {
    const videoId = extractYouTubeId(d.video);
    return videoId ? { kind: 'youtube', videoId } : null;
  }
  const url = d.image.trim();
  return isImageUrl(url) ? { kind: 'image', url } : null;
}

function renderPreview(): void {
  const fallback: ScreenSource = { kind: 'eq' };
  const state: StageScreensState = {
    mode,
    left: toSource(drafts.left) ?? fallback, center: toSource(drafts.center) ?? fallback, right: toSource(drafts.right) ?? fallback,
  };
  const shown = effectiveSources(state);
  $('preview').replaceChildren(...SLOTS.map(([slot, name]) => {
    const s = shown[slot];
    const src = s.kind === 'youtube' ? `https://i.ytimg.com/vi/${s.videoId}/mqdefault.jpg` : s.kind === 'image' ? resolveImageUrl(s.url) : null;
    return h('figure', { class: slot },
      src ? h('img', { src, alt: '', referrerpolicy: 'no-referrer' }) : h('div', { class: 'eq' }, h('i'), h('i'), h('i'), h('i'), h('i')),
      h('figcaption', {}, mode === 'sync' ? `${name} · 同步` : name));
  }));
}

function card(slot: ScreenSlot, name: string): HTMLElement {
  const d = drafts[slot];
  const field = (kind: 'video' | 'image', placeholder: string, presets: readonly [string, string][]) => {
    const input = h('input', { value: d[kind], placeholder, 'aria-label': `${name} ${placeholder}`, autocomplete: 'off', spellcheck: 'false' });
    const error = h('p', { class: 'error', hidden: !!toSource(d) }, kind === 'video' ? '認不出這個 YouTube 網址或 ID' : '請輸入 http(s) 圖片網址');
    const set = (v: string) => {
      d[kind] = v;
      error.hidden = !!toSource(d);
      chips.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.value === v)));
      renderPreview();
    };
    input.addEventListener('input', () => set(input.value));
    const chips = h('div', { class: 'chips' }, ...presets.map(([value, label]) =>
      h('button', { type: 'button', 'data-value': value, 'aria-pressed': String(value === d[kind]), onclick: () => { input.value = value; set(value); } }, label)));
    return h('div', { class: 'field' }, chips, input, error);
  };
  return h('article', {},
    h('h3', {}, mode === 'sync' ? '三屏主控（左・中・右同步）' : name),
    h('div', { class: 'pills' }, ...KINDS.map(([kind, label]) =>
      h('button', { type: 'button', 'aria-pressed': String(d.kind === kind), onclick: () => { d.kind = kind; renderScreens(); } }, label))),
    d.kind === 'youtube' ? field('video', '貼上任何 YouTube 網址或 ID', S.ytPresets)
      : d.kind === 'image' ? field('image', '圖片 / GIF 網址', POSTER_PRESETS)
        : h('p', { class: 'hint' }, '顯示舞台本身的 3D 音樂頻譜' + (slot === 'center' ? '，音樂照常播放' : '')));
}

function renderScreens(): void {
  document.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === mode)));
  const box = $('screens');
  box.dataset.mode = mode;
  // sync mode is steered by the centre's source
  box.replaceChildren(...(mode === 'sync' ? [card('center', '中央主屏')] : SLOTS.map(([slot, name]) => card(slot, name))));
  renderPreview();
}

// ───────── sync ─────────
let sync: LiveSyncChannel;
let sign: Sign;
const verify = createVerifier(ADMIN_PUBLIC_KEY);

const SHOW_GROUP = ['rehearse10', 'celebrate', 'reset'] as const;
const OVERDRIVE_GROUP = ['overdriveOn', 'overdriveOff'] as const;
const GRAPES_GROUP = ['grapes36', 'grapes12', 'grapesStop'] as const;
let showTs = 0;
let overdriveTs = 0;
let grapesTs = 0;
let activeShow: string | null = null;
let activeOverdrive: string | null = null;
let activeGrapes: string | null = null;

function paintActionHighlights(): void {
  document.querySelectorAll<HTMLButtonElement>('[data-action]').forEach((b) => {
    const a = b.dataset.action!;
    if ((SHOW_GROUP as readonly string[]).includes(a)) b.setAttribute('aria-pressed', String(a === activeShow));
    else if ((OVERDRIVE_GROUP as readonly string[]).includes(a)) b.setAttribute('aria-pressed', String(a === activeOverdrive));
    else if ((GRAPES_GROUP as readonly string[]).includes(a)) b.setAttribute('aria-pressed', String(a === activeGrapes));
  });
}

function resetActionHighlights(): void {
  showTs = 0;
  overdriveTs = 0;
  grapesTs = 0;
  activeShow = null;
  activeOverdrive = null;
  activeGrapes = null;
  paintActionHighlights();
}

function applyActionHighlight(cmd: LiveCommand): void {
  if (cmd.type === 'config' && cmd.targetTime !== undefined) {
    if (cmd.ts >= showTs) {
      showTs = cmd.ts;
      activeShow = null;
      paintActionHighlights();
    }
    return;
  }
  if (cmd.type !== 'show') return;
  const a = cmd.action;
  if ((SHOW_GROUP as readonly string[]).includes(a)) {
    if (cmd.ts >= showTs) {
      showTs = cmd.ts;
      activeShow = a;
    }
    if ((a === 'reset' || a === 'rehearse10') && cmd.ts >= overdriveTs && activeOverdrive === 'overdriveOn') {
      activeOverdrive = null;
    }
    paintActionHighlights();
  } else if ((OVERDRIVE_GROUP as readonly string[]).includes(a)) {
    if (cmd.ts >= overdriveTs) {
      overdriveTs = cmd.ts;
      activeOverdrive = a;
      paintActionHighlights();
    }
  } else if ((GRAPES_GROUP as readonly string[]).includes(a)) {
    if (cmd.ts >= grapesTs) {
      grapesTs = cmd.ts;
      activeGrapes = a;
      paintActionHighlights();
    }
  }
}

const toLocalInput = (ms: number) => new Date(ms - new Date(ms).getTimezoneOffset() * 60_000).toISOString().slice(0, 19);

/** Reflects what another console (or this one, earlier) has pushed. */
function onRemote(cmd: LiveCommand): void {
  if (cmd.type === 'screens') {
    loadState(cmd.state);
    renderScreens();
  } else if (cmd.type === 'config') {
    if (cmd.title) $<HTMLInputElement>('title').value = cmd.title;
    if (cmd.headline) $<HTMLInputElement>('headline').value = cmd.headline;
    if (cmd.targetTime) $<HTMLInputElement>('target').value = toLocalInput(cmd.targetTime);
    applyActionHighlight(cmd);
  } else if (cmd.type === 'show') {
    applyActionHighlight(cmd);
  }
}

async function send(body: LiveCommandBody, done: string): Promise<void> {
  const cmd = createCommand(body);
  applyActionHighlight(cmd);
  const ok = await sync.publish(cmd);
  if (ok) return toast(`✓ ${done}`);
  // being able to listen does not mean the relay accepts what we send, so stop claiming it
  $('status').dataset.status = 'offline';
  $('status').querySelector('span')!.textContent = '無法發送到其他裝置 · 僅本機分頁同步';
  toast(`「${done}」未能送到其他裝置（中繼伺服器拒絕或無法連線），僅本機分頁收到`, true);
}

const viewerLink = () => {
  const url = new URL('./index.html', location.href);
  url.searchParams.set('room', sync.roomId);
  return url.href;
};

const grapesLink = () => {
  const url = new URL('./grapes.html', location.href);
  url.searchParams.set('room', sync.roomId);
  return url.href;
};

function connect(roomId: string): void {
  sync?.close();
  resetActionHighlights();
  sync = createLiveSync(roomId, onRemote, { sign, verify, presence: 'watch' });
  sync.onOnline((n) => { $('online').textContent = n === null ? '' : `觀眾 ${S.online(n)}`; });
  sync.onStatus((s) => {
    const el = $('status');
    el.dataset.status = s;
    el.querySelector('span')!.textContent = s === 'online' ? '已連線 · 可跨裝置同步' : s === 'connecting' ? '連線中…' : '離線 · 僅本機分頁同步';
  });
  $<HTMLInputElement>('room').value = roomId;
  $<HTMLInputElement>('link').value = viewerLink();
  $<HTMLAnchorElement>('open').href = viewerLink();
  $<HTMLAnchorElement>('open-grapes').href = grapesLink();
  const here = new URL(location.href);
  here.searchParams.set('room', roomId);
  history.replaceState(null, '', here);
}

// ───────── wiring ─────────
$<HTMLInputElement>('room').addEventListener('change', (e) => {
  const roomId = resolveRoomId(`?room=${encodeURIComponent((e.target as HTMLInputElement).value)}`);
  connect(roomId);
  toast(`已切換到房間 ${roomId}`);
});
$('copy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(viewerLink());
    toast('✓ 觀眾連結已複製');
  } catch {
    $<HTMLInputElement>('link').select();
    toast('瀏覽器不允許自動複製，請手動複製下方連結', true);
  }
});

$('copy-grapes').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(grapesLink());
    toast('✓ 葡萄頁連結已複製');
  } catch {
    toast(`請手動複製：${grapesLink()}`, true);
  }
});

document.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((b) => b.addEventListener('click', () => {
  mode = b.dataset.mode as StageScreensState['mode'];
  renderScreens();
}));

$('push').addEventListener('click', () => {
  const state = { mode } as StageScreensState;
  for (const [slot, name] of SLOTS) {
    const source = toSource(drafts[slot]);
    // in sync mode only the centre is on screen, so a half-typed wing must not block it
    if (!source && (mode === 'independent' || slot === 'center')) return toast(`${mode === 'sync' ? '主控' : name}的網址無法使用`, true);
    state[slot] = source ?? { kind: 'eq' };
  }
  void send({ type: 'screens', state }, '已同步到舞台螢幕');
});

document.querySelectorAll<HTMLButtonElement>('[data-action]').forEach((b) => b.addEventListener('click', () => {
  void send({ type: 'show', action: b.dataset.action as ShowAction }, `已觸發：${b.textContent}`);
}));

const dmText = $<HTMLInputElement>('dm-text');
$('emoji').append(...EMOJI.map((e) => h('button', {
  type: 'button',
  onclick: () => { dmText.setRangeText(e, dmText.selectionStart ?? dmText.value.length, dmText.selectionEnd ?? dmText.value.length, 'end'); dmText.focus(); },
}, e)));
$('dm').addEventListener('submit', (e) => {
  e.preventDefault();
  const text = dmText.value.trim();
  if (!text) return toast('請先輸入彈幕', true);
  dmText.value = '';
  void send({ type: 'danmaku', text, pinned: $<HTMLInputElement>('dm-pin').checked }, '彈幕已發送');
});

const defaults = defaultPrefs();
$<HTMLInputElement>('title').value = defaults.title;
$<HTMLInputElement>('headline').value = defaults.headline;
// after the 00:30 show a settings push must not send everyone back to 2027
$<HTMLInputElement>('target').value = toLocalInput(Date.now() >= SHOW_AT ? NEXT_TARGET : defaults.targetTime);
if (Date.now() >= SHOW_AT) {
  $<HTMLInputElement>('title').value = NEXT_TITLE;
  $<HTMLInputElement>('headline').value = NEXT_HEADLINE;
}
$('config').addEventListener('submit', (e) => {
  e.preventDefault();
  const targetTime = new Date($<HTMLInputElement>('target').value).getTime();
  if (!Number.isFinite(targetTime)) return toast('請選擇倒數目標時間', true);
  void send({ type: 'config', title: $<HTMLInputElement>('title').value, headline: $<HTMLInputElement>('headline').value, targetTime }, '活動設定已推送');
});

renderScreens();

// ───────── password gate: nothing connects until the key is unlocked ─────────
const SAVED = 'klcc-admin-password';
const gated = document.querySelectorAll<HTMLElement>('header, main');
gated.forEach((el) => { el.inert = true; });

async function unlock(password: string): Promise<boolean> {
  try { sign = await unlockSigner(password, ADMIN_PRIVATE_KEY); } catch { return false; }
  try { sessionStorage.setItem(SAVED, password); } catch { /* private mode */ }
  gated.forEach((el) => { el.inert = false; });
  $('gate').remove();
  connect(resolveRoomId(location.search));
  return true;
}

$('gate').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = $<HTMLInputElement>('password');
  if (!(await unlock(input.value.trim()))) {
    $('gate-error').hidden = false;
    input.select();
  }
});
try {
  const saved = sessionStorage.getItem(SAVED);
  if (saved) void unlock(saved);
} catch { /* blocked storage */ }
