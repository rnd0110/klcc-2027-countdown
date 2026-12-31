import type * as THREE from 'three';
import { h } from '../ui/dom';
import type { ScreenSlot, ScreenSource, StageScreensState } from '../core/liveSync';
import { WING } from '../scene/stage/layout';
import { embedUrl, type YouTubeStage } from './YouTubeStage';

/** Wing layout size in CSS pixels; the same 13 : 8.5 shape as the LED panel behind it. */
export const WING_PX = { w: 960, h: Math.round((960 * WING.h) / WING.w) };

const POSTERS: Record<string, { title: string; sub: string; from: string; to: string }> = {
  'preset:newyear': { title: '2027 新年快樂', sub: 'HAPPY NEW YEAR', from: '#7d5f2b', to: '#04060b' },
  'preset:countdown': { title: '一起倒數', sub: 'KUALA LUMPUR 2027', from: '#1b2a5c', to: '#04060b' },
  'preset:party': { title: '全場嗨起來', sub: '🎉 MAKE SOME NOISE 🎉', from: '#7a1f4f', to: '#0b0418' },
};
export const POSTER_PRESETS: readonly [string, string][] = Object.entries(POSTERS).map(([url, p]) => [url, p.title]);

/** Built-in posters travel as a short `preset:` name and are drawn on the viewer's device. */
export function resolveImageUrl(url: string): string {
  const p = POSTERS[url];
  if (!p) return url.startsWith('preset:') ? '' : url;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720">
<defs><radialGradient id="g" r="75%"><stop offset="0" stop-color="${p.from}"/><stop offset="1" stop-color="${p.to}"/></radialGradient></defs>
<rect width="1280" height="720" fill="url(#g)"/><rect x="24" y="24" width="1232" height="672" fill="none" stroke="#e8c97b" stroke-width="3"/>
<g text-anchor="middle" font-family="serif" fill="#f7e7b4"><text x="640" y="370" font-size="120">${p.title}</text><text x="640" y="480" font-size="44" letter-spacing="8">${p.sub}</text></g></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/** Wings start as the audio-reactive LED panels, which is how the stage looks without an admin. */
export const defaultScreens = (videoId: string): StageScreensState => ({
  mode: 'independent', left: { kind: 'eq' }, center: { kind: 'youtube', videoId }, right: { kind: 'eq' },
});

/** What each screen shows. In sync mode the centre's source wins everywhere. */
export function effectiveSources(s: StageScreensState): Record<ScreenSlot, ScreenSource> {
  return s.mode === 'sync' ? { left: s.center, center: s.center, right: s.center } : { left: s.left, center: s.center, right: s.right };
}

export interface ScreenHost {
  mountElement(el: HTMLElement, position: THREE.Vector3Tuple, scale: number, rotationY?: number): THREE.Object3D;
}
export type CenterScreen = Pick<YouTubeStage, 'screen' | 'videoId' | 'mode' | 'load'>;

export interface MultiStageOptions {
  /** The centre video changed: persist it so a viewer who has not entered yet starts on it. */
  onCenterVideo?: (videoId: string) => void;
  onApply?: (state: StageScreensState) => void;
  location?: Pick<Location, 'protocol' | 'hostname' | 'origin'>;
}

const FILL = 'position:absolute;inset:0;width:100%;height:100%;border:0;';

class Wing {
  readonly el: HTMLElement;
  private frame: HTMLIFrameElement;
  private img: HTMLImageElement;
  private videoId: string | null = null;
  private source: ScreenSource = { kind: 'eq' };
  private visible = true;
  mounted = false;

  constructor(private slot: 'left' | 'right', private at: MultiStageOptions['location']) {
    this.frame = h('iframe', {
      title: `${slot} wing screen`, tabindex: -1, allow: 'autoplay; encrypted-media',
      referrerpolicy: 'strict-origin-when-cross-origin',
    });
    this.img = h('img', { alt: '', referrerpolicy: 'no-referrer' });
    this.frame.style.cssText = `${FILL}background:#000;opacity:0;`;
    this.img.style.cssText = `${FILL}object-fit:cover;opacity:0;`;
    this.el = h('div', { class: 'wing-screen', 'data-slot': slot }, this.frame, this.img);
    // never clickable: a click on the player could unmute it and echo the centre
    this.el.style.cssText = `width:${WING_PX.w}px;height:${WING_PX.h}px;pointer-events:none;opacity:0;transition:opacity 320ms;`;
  }

  mount(host: ScreenHost): void {
    if (this.mounted) return;
    const side = this.slot === 'left' ? -1 : 1;
    host.mountElement(this.el, [side * WING.x, WING.y, WING.z], WING.w / WING_PX.w, -side * WING.yaw);
    this.mounted = true;
    this.render(this.source);
  }

  setVisible(v: boolean): void {
    this.visible = v;
    this.paint();
  }

  render(source: ScreenSource): void {
    this.source = source;
    // without a 3D stage there is nowhere to show it, so nothing is downloaded
    if (!this.mounted) return;
    const id = source.kind === 'youtube' ? source.videoId : null;
    if (id !== this.videoId) {
      this.videoId = id;
      this.frame.src = id ? embedUrl(id, this.at ?? location, true) : 'about:blank';
    }
    if (source.kind === 'image') this.img.src = resolveImageUrl(source.url);
    this.frame.style.opacity = id ? '1' : '0';
    this.img.style.opacity = source.kind === 'image' ? '1' : '0';
    this.paint();
  }

  private paint(): void {
    this.el.style.opacity = this.visible && this.source.kind !== 'eq' ? '1' : '0';
  }
}

export class MultiStageScreens {
  private state: StageScreensState;
  private left: Wing;
  private right: Wing;
  private poster: HTMLImageElement;

  constructor(private center: CenterScreen, private opts: MultiStageOptions = {}) {
    this.state = defaultScreens(center.videoId);
    this.left = new Wing('left', opts.location);
    this.right = new Wing('right', opts.location);
    this.poster = h('img', { class: 'stage-poster', alt: '', referrerpolicy: 'no-referrer' });
    this.poster.style.cssText = `${FILL}object-fit:cover;opacity:0;pointer-events:none;`;
    // a child of the player's screen, so it follows its placement and final-ten blackout
    center.screen.append(this.poster);
    // the player owns the screen's inline pointer-events, so EQ mode needs a rule that outranks it
    center.screen.append(h('style', {}, '.stage-screen[data-source="eq"], .stage-screen[data-source="eq"] * { pointer-events:none !important; } .stage-screen[data-source="eq"] iframe { opacity:0; }'));
    center.screen.dataset.source = 'youtube';
  }

  /** True when the centre shows the 3D LED wall instead of video or poster. */
  get centerIsEq(): boolean { return this.state.center.kind === 'eq'; }

  /** Mounts the two wings. The centre stays mounted by `world.mountScreen(yt.screen)`. */
  mount(host: ScreenHost): void {
    this.left.mount(host);
    this.right.mount(host);
  }

  applyState(state: StageScreensState): void {
    this.state = structuredClone(state);
    const shown = effectiveSources(this.state);
    this.renderCenter(shown.center);
    this.left.render(shown.left);
    this.right.render(shown.right);
    this.opts.onApply?.(this.getState());
  }

  setWingVisibility(visible: boolean): void {
    this.left.setVisible(visible);
    this.right.setVisible(visible);
  }

  getState(): StageScreensState { return structuredClone(this.state); }

  /** The player itself is only hidden visually, so the concert keeps sounding under EQ or a poster. */
  private renderCenter(source: ScreenSource): void {
    if (source.kind === 'youtube') {
      if (source.videoId !== this.center.videoId) {
        // a closed player must not autoplay before the visitor enters
        if (this.center.mode === 'closed') this.center.videoId = source.videoId;
        else this.center.load(source.videoId);
      }
      this.opts.onCenterVideo?.(source.videoId);
    }
    if (source.kind === 'image') this.poster.src = resolveImageUrl(source.url);
    this.poster.style.opacity = source.kind === 'image' ? '1' : '0';
    this.center.screen.dataset.source = source.kind;
  }
}
