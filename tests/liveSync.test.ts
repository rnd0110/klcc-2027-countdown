import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createCommand, createLiveSync, decodeMqttPublish, DEFAULT_ROOM, MQTT_BROKER_URL, mqttPublishPacket,
  parseCommand, parseScreensState, resolveRoomId,
  type LiveCommand, type LiveSyncChannel, type LiveSyncEnv, type StageScreensState,
} from '../src/core/liveSync';
import { MultiStageScreens, type CenterScreen, type ScreenHost } from '../src/features/MultiStageScreens';
import { WING } from '../src/scene/stage/layout';

const A = '3o0T4z6oT4Y', B = 'TidwOi0NMI0', C = 'Fpn1imb9qZg';
const yt = (videoId: string) => ({ kind: 'youtube' as const, videoId });
const screens: StageScreensState = { mode: 'independent', left: yt(B), center: yt(A), right: { kind: 'eq' } };

describe('resolveRoomId', () => {
  it.each([
    ['', DEFAULT_ROOM], ['?room=vip_01', 'vip_01'], ['?room=a', DEFAULT_ROOM], ['?room=../a b<c>', 'abc'],
    [`?room=${'x'.repeat(50)}`, 'x'.repeat(32)],
  ])('%s', (search, room) => expect(resolveRoomId(search)).toBe(room));
});

describe('validation', () => {
  it('accepts a full screens state', () => expect(parseScreensState(screens)).toEqual(screens));

  it.each([
    { ...screens, mode: 'both' },
    { ...screens, left: yt('short') },
    { ...screens, right: { kind: 'image', url: 'javascript:alert(1)' } },
    { mode: 'sync', center: yt(A) },
  ])('rejects %j', (s) => expect(parseScreensState(s)).toBeNull());

  it('drops malformed commands', () => {
    for (const raw of ['{nope', '{}', JSON.stringify({ id: 'x', ts: 1, type: 'show', action: 'format-disk' }), JSON.stringify({ id: 'x', ts: 1, type: 'config' })]) {
      expect(parseCommand(raw)).toBeNull();
    }
  });
});

const memory = () => {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
};
const flush = () => new Promise((r) => setTimeout(r, 30));

class FakeWebSocket {
  static last: FakeWebSocket;
  readyState = 1;
  binaryType = 'arraybuffer';
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onmessage: ((e: { data: ArrayBuffer }) => void) | null = null;
  sent: Uint8Array[] = [];
  constructor(readonly url: string, readonly protocols?: string | string[]) { FakeWebSocket.last = this; }
  send(data: Uint8Array): void {
    this.sent.push(data);
    // Auto-reply CONNACK when CONNECT (0x10) arrives
    if ((data[0]! >> 4) === 1) {
      const ack = new Uint8Array([0x20, 0x02, 0x00, 0x00]);
      this.onmessage?.({ data: ack.buffer });
    }
  }
  close(): void { this.readyState = 3; }
  emitPublish(topic: string, cmd: unknown, retain = false): void {
    const pkt = mqttPublishPacket(topic, JSON.stringify(cmd), retain);
    this.onmessage?.({ data: pkt.buffer.slice(pkt.byteOffset, pkt.byteOffset + pkt.byteLength) });
  }
}

describe('createLiveSync', () => {
  const open: LiveSyncChannel[] = [];
  const make = (room: string, got: LiveCommand[], env: LiveSyncEnv) => {
    const sync = createLiveSync(room, (c) => got.push(c), env);
    open.push(sync);
    return sync;
  };
  afterEach(() => { for (const s of open.splice(0)) s.close(); });
  const local = (): LiveSyncEnv => ({ WebSocket: null, storage: memory() });

  it('delivers over BroadcastChannel to others in the same room only', async () => {
    const mine: LiveCommand[] = [], theirs: LiveCommand[] = [], other: LiveCommand[] = [];
    const a = make('room-bc', mine, local());
    make('room-bc', theirs, local());
    make('room-else', other, local());
    const cmd = createCommand({ type: 'show', action: 'salvo' });
    await a.publish(cmd);
    await a.publish(cmd);
    await flush();
    expect(theirs).toEqual([cmd]);
    expect(mine).toEqual([]);
    expect(other).toEqual([]);
  });

  it('replays the stored screens snapshot to a late joiner', async () => {
    const storage = memory();
    const env = { BroadcastChannel: null, WebSocket: null, storage };
    const cmd = createCommand({ type: 'screens', state: screens });
    await make('room-snap', [], env).publish(cmd);
    const got: LiveCommand[] = [];
    make('room-snap', got, env);
    await flush();
    expect(got).toEqual([cmd]);
  });

  it('connects over MQTT WSS, publishes retained screens & live events, and deduplicates', async () => {
    const got: LiveCommand[] = [];
    const sync = make('room-net', got, { BroadcastChannel: null, WebSocket: FakeWebSocket as never, storage: null });
    const status: string[] = [];
    sync.onStatus((s) => status.push(s));
    expect(FakeWebSocket.last.url).toBe(MQTT_BROKER_URL);
    FakeWebSocket.last.onopen!();
    await flush();
    // Retained screen state delivered on join
    const retained: LiveCommand = { id: 's2', ts: 4, type: 'screens', state: screens };
    FakeWebSocket.last.emitPublish('klcc2027/live/room-net/screens', retained, true);
    expect(got).toEqual([retained]);

    // Publish live danmaku & retained screens
    const mine = createCommand({ type: 'danmaku', text: 'hi' });
    expect(await sync.publish(mine)).toBe(true);
    const decoded = decodeMqttPublish(FakeWebSocket.last.sent.at(-1)!);
    expect(decoded?.topic).toBe('klcc2027/live/room-net/events');
    expect(decoded?.retain).toBe(false);

    const scrCmd = createCommand({ type: 'screens', state: { ...screens, mode: 'sync' } });
    expect(await sync.publish(scrCmd)).toBe(true);
    expect(decodeMqttPublish(FakeWebSocket.last.sent.at(-1)!)?.retain).toBe(true);

    // Own echo ignored, duplicate remote event ignored
    FakeWebSocket.last.emitPublish('klcc2027/live/room-net/events', mine, false);
    FakeWebSocket.last.emitPublish('klcc2027/live/room-net/events', { id: 'live1', ts: 7, type: 'show', action: 'reset' }, false);
    FakeWebSocket.last.emitPublish('klcc2027/live/room-net/events', { id: 'live1', ts: 7, type: 'show', action: 'reset' }, false);
    expect(got.map((c) => c.id)).toEqual(['s2', 'live1']);
    expect(status).toEqual(['connecting', 'online']);
  });

  it('stays quiet when offline', async () => {
    const sync = make('room-off', [], { BroadcastChannel: null, WebSocket: null, storage: null });
    await expect(sync.publish(createCommand({ type: 'show', action: 'salvo' }))).resolves.toBe(false);
  });
});

class FakeEl {
  style = { cssText: '', opacity: '', width: '' };
  dataset: Record<string, string> = {};
  children: FakeEl[] = [];
  src = '';
  className = '';
  constructor(readonly tag: string) {}
  append(...c: unknown[]): void { this.children.push(...c.filter((x): x is FakeEl => x instanceof FakeEl)); }
  setAttribute(): void {}
  addEventListener(): void {}
}

describe('MultiStageScreens', () => {
  beforeEach(() => vi.stubGlobal('document', { createElement: (tag: string) => new FakeEl(tag) }));
  afterEach(() => vi.unstubAllGlobals());

  const setup = (mode: 'closed' | 'visible' = 'visible') => {
    const screen = new FakeEl('div');
    const center = {
      screen: screen as unknown as HTMLElement, videoId: A, mode,
      load: vi.fn((id: string) => { center.videoId = id; }),
    };
    const mounted: { el: FakeEl; pos: number[]; rot: number }[] = [];
    const host: ScreenHost = { mountElement: (el, pos, _s, rot = 0) => { mounted.push({ el: el as unknown as FakeEl, pos, rot }); return null as never; } };
    const onCenterVideo = vi.fn();
    const stage = new MultiStageScreens(center as CenterScreen, { onCenterVideo, location: { protocol: 'https:', hostname: 'x.test', origin: 'https://x.test' } });
    stage.mount(host);
    const wing = (i: number) => {
      const [frame, img] = mounted[i]!.el.children;
      return { el: mounted[i]!.el, frame: frame!, img: img! };
    };
    return { stage, center, screen, mounted, wing, onCenterVideo };
  };

  it('mounts angled wings at the layout coordinates, showing the EQ by default', () => {
    const { mounted, wing } = setup();
    expect(mounted.map((m) => [m.pos, m.rot])).toEqual([[[-WING.x, WING.y, WING.z], WING.yaw], [[WING.x, WING.y, WING.z], -WING.yaw]]);
    expect(wing(0).el.style.opacity).toBe('0');
    expect(wing(0).frame.src).toBe('');
  });

  it('sync plays the centre video on all three, wings always muted', () => {
    const { stage, center, wing, onCenterVideo } = setup();
    stage.applyState({ mode: 'sync', left: { kind: 'eq' }, center: yt(C), right: yt(B) });
    expect(center.load).toHaveBeenCalledWith(C);
    expect(onCenterVideo).toHaveBeenCalledWith(C);
    for (const i of [0, 1]) {
      expect(wing(i).frame.src).toContain(`/embed/${C}?`);
      expect(wing(i).frame.src).toContain('mute=1');
      expect(wing(i).el.style.opacity).toBe('1');
    }
  });

  it('independent gives each screen its own source, and EQ clears a wing player', () => {
    const { stage, center, screen, wing } = setup();
    stage.applyState({ mode: 'sync', left: yt(A), center: yt(B), right: yt(A) });
    stage.applyState({ mode: 'independent', left: { kind: 'image', url: 'https://x.test/a.gif' }, center: { kind: 'eq' }, right: yt(C) });
    expect(wing(0).img.src).toBe('https://x.test/a.gif');
    expect(wing(0).frame.src).toBe('about:blank');
    expect(wing(1).frame.src).toContain(`/embed/${C}?`);
    expect(screen.dataset.source).toBe('eq');
    expect(stage.centerIsEq).toBe(true);
    // the concert keeps playing under the EQ
    expect(center.videoId).toBe(B);
    expect(stage.getState().mode).toBe('independent');
  });

  it('does not open a closed player, only retargets it', () => {
    const { stage, center } = setup('closed');
    stage.applyState({ ...screens, center: yt(C) });
    expect(center.load).not.toHaveBeenCalled();
    expect(center.videoId).toBe(C);
  });

  it('hides and restores the wings around the final ten', () => {
    const { stage, wing } = setup();
    stage.applyState({ ...screens, mode: 'sync' });
    stage.setWingVisibility(false);
    expect(wing(0).el.style.opacity).toBe('0');
    stage.setWingVisibility(true);
    expect(wing(0).el.style.opacity).toBe('1');
  });
});
