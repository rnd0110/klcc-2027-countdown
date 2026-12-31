import { h } from '../ui/dom';
import { S } from '../content/strings';
import type { PartyEventBus } from '../core/PartyEventBus';
import type { YouTubeMode } from '../core/types';
import type { Scheduler, Scope } from '../core/Scheduler';
import { isYouTubeId } from './youtubeId';

const ORIGIN = 'https://www.youtube.com';
/**
 * Fixed layout size of the player in CSS pixels. The 3D scene alone scales it into world units, so
 * device pixel ratio never enters the sizing.
 */
export const SCREEN_PX = { w: 1280, h: 720 };

export function isMobileAutoplay(ua = typeof navigator !== 'undefined' ? navigator.userAgent : ''): boolean {
  return /iPhone|iPad|iPod|Android/i.test(ua);
}

export function embedUrl(videoId: string, at: Pick<Location, 'protocol' | 'hostname' | 'origin'>, muted = false): string {
  const q = new URLSearchParams({ autoplay: '1', rel: '0', playsinline: '1', enablejsapi: '1' });
  // a muted entry (or iOS/Android autoplay policy) must start muted so playback begins immediately
  if (muted) q.set('mute', '1');
  // when a video ends the player moves on through the other presets, then round again
  q.set('loop', '1');
  // the video itself goes last: the loop only repeats what is in this list
  q.set('playlist', [...S.ytPresets.map(([id]) => id).filter((id) => id !== videoId), videoId].join(','));
  // an http://127.0.0.1 origin makes YouTube refuse label videos, so it is only sent where it is accepted
  if (at.protocol === 'https:' || at.hostname === 'localhost') q.set('origin', at.origin);
  return `${ORIGIN}/embed/${videoId}?${q}`;
}

/**
 * Keep-audio contract: one iframe, created once and never moved in the DOM. Hiding is opacity on
 * the screen element (never display:none); only `closed` may clear its src.
 */
export class YouTubeStage {
  mode: YouTubeMode = 'closed';
  videoId: string;
  /** The stage screen. The 3D scene mounts this once and positions it. */
  readonly screen: HTMLElement;
  private frame: HTMLIFrameElement;
  private unmuteBtn: HTMLButtonElement;
  private muted = false;
  /** True while mobile Safari/Chrome forced muted start; cleared as soon as the user taps unmute. */
  private mobileMuted = false;
  private volume = 100;
  private target = 100;
  private ramp: Scope;
  private sync: Scope;

  constructor(private bus: PartyEventBus, initialId: string, scheduler: Scheduler) {
    this.videoId = initialId;
    this.ramp = scheduler.scope('yt-volume');
    this.sync = scheduler.scope('yt-sync');
    this.frame = h('iframe', {
      id: 'yt-frame', title: S.ytFrameTitle, allowfullscreen: true,
      allow: 'autoplay; encrypted-media; picture-in-picture; fullscreen',
      referrerpolicy: 'strict-origin-when-cross-origin',
    });
    this.unmuteBtn = h('button', {
      type: 'button',
      class: 'stage-unmute',
      hidden: true,
      onclick: (e: Event) => {
        e.stopPropagation();
        this.mobileMuted = false;
        this.unmuteBtn.hidden = true;
        this.command('playVideo');
        this.forwardAudio();
      },
    }, '點此開啟舞台聲音');
    this.frame.addEventListener('load', () => {
      this.command('playVideo');
      this.forwardAudio();
      // the player can start listening a little after the document loads
      this.sync.cancel();
      for (const t of [0.6, 1.5, 3]) {
        this.sync.after(t, () => {
          this.command('playVideo');
          this.forwardAudio();
        });
      }
    });
    this.screen = h('div', { class: 'stage-screen', 'data-mode': 'closed' }, this.frame, this.unmuteBtn);
    this.screen.style.width = `${SCREEN_PX.w}px`;
    this.screen.style.height = `${SCREEN_PX.h}px`;

    this.setMode('closed');
  }

  private setMode(mode: YouTubeMode): void {
    const visible = mode === 'visible';
    this.mode = mode;
    this.screen.dataset.mode = mode;
    this.screen.style.opacity = visible ? '1' : '0';
    this.screen.style.pointerEvents = visible ? 'auto' : 'none';
    this.screen.inert = !visible;
    this.unmuteBtn.hidden = !(visible && this.mobileMuted && !this.muted);
    this.bus.emit('yt:mode', { mode, videoId: this.videoId });
  }

  private startSrc(id: string): string {
    const forceMute = !this.muted && isMobileAutoplay();
    this.mobileMuted = forceMute;
    return embedUrl(id, location, this.muted || forceMute);
  }

  /** Loads a video. Keeps the current visibility; a closed stage opens. */
  load(id: string): void {
    if (!isYouTubeId(id)) return;
    this.videoId = id;
    this.frame.src = this.startSrc(id);
    this.setMode(this.mode === 'audioOnly' ? 'audioOnly' : 'visible');
  }

  show(): void {
    if (this.mode === 'closed') this.frame.src = this.startSrc(this.videoId);
    this.setMode('visible');
  }

  hideKeepAudio(): void {
    if (this.mode === 'visible') this.setMode('audioOnly');
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (!m && this.mobileMuted) this.mobileMuted = false;
    this.unmuteBtn.hidden = !(this.mode === 'visible' && this.mobileMuted && !this.muted);
    this.forwardAudio();
  }

  get targetVolume(): number { return this.target; }

  /** Ramps the player volume (0..100). A new call replaces the ramp in progress. */
  setTargetVolume(vol: number, durationSec: number): void {
    this.ramp.cancel();
    this.target = Math.round(Math.min(100, Math.max(0, vol)));
    const from = this.volume;
    const steps = Math.max(1, Math.round(durationSec * 10));
    if (from === this.target) return;
    for (let i = 1; i <= steps; i++) {
      this.ramp.after((durationSec * i) / steps, () => {
        this.volume = Math.round(from + ((this.target - from) * i) / steps);
        this.forwardVolume();
      });
    }
  }

  private forwardAudio(): void {
    const isMuted = this.muted || this.mobileMuted;
    this.command(isMuted ? 'mute' : 'unMute');
    this.forwardVolume();
  }

  /** Held back while muted; unmuting sends the current level. */
  private forwardVolume(): void {
    if (!this.muted && !this.mobileMuted) this.command('setVolume', [this.volume]);
  }

  private command(func: string, args: unknown[] = []): void {
    if (this.mode === 'closed') return;
    this.frame.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args }), ORIGIN);
  }
}
