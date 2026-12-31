import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createCommand, createLiveSync, decodeMqttPublish, DEFAULT_ROOM, MQTT_BROKER_URL, mqttPublishPacket,
  parseCommand, parseScreensState, resolveRoomId, retainedSlot,
  type LiveCommand, type LiveSyncChannel, type LiveSyncEnv, type StageScreensState,
} from '../src/core/liveSync';
import { createVerifier, type Sign } from '../src/core/adminAuth';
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

  it('routes stateful commands to retained subtopics and keeps one-shot FX on events', async () => {
    expect(retainedSlot(createCommand({ type: 'screens', state: screens }))).toBe('screens');
    expect(retainedSlot(createCommand({ type: 'config', title: 'Hi' }))).toBe('config');
    for (const action of ['rehearse10', 'celebrate', 'reset'] as const) {
      expect(retainedSlot(createCommand({ type: 'show', action }))).toBe('show');
    }
    for (const action of ['overdriveOn', 'overdriveOff'] as const) {
      expect(retainedSlot(createCommand({ type: 'show', action }))).toBe('overdrive');
    }
    for (const action of ['grapes36', 'grapes12', 'grapesStop'] as const) {
      expect(retainedSlot(createCommand({ type: 'show', action }))).toBe('grapes');
    }
    for (const action of ['salvo', 'landmarks', 'sparks', 'bombKlcc', 'rebuildKlcc'] as const) {
      expect(retainedSlot(createCommand({ type: 'show', action }))).toBeNull();
    }
    expect(retainedSlot(createCommand({ type: 'danmaku', text: 'hi' }))).toBeNull();

    const sync = make('room-slots', [], { BroadcastChannel: null, WebSocket: FakeWebSocket as never, storage: null });
    FakeWebSocket.last.onopen!();
    await flush();
    const cases: [LiveCommand, string, boolean][] = [
      [createCommand({ type: 'show', action: 'rehearse10' }), 'klcc2027/live/room-slots/show', true],
      [createCommand({ type: 'show', action: 'overdriveOn' }), 'klcc2027/live/room-slots/overdrive', true],
      [createCommand({ type: 'show', action: 'grapes36' }), 'klcc2027/live/room-slots/grapes', true],
      [createCommand({ type: 'show', action: 'salvo' }), 'klcc2027/live/room-slots/events', false],
    ];
    for (const [cmd, topic, retain] of cases) {
      expect(await sync.publish(cmd)).toBe(true);
      const decoded = decodeMqttPublish(FakeWebSocket.last.sent.at(-1)!);
      expect(decoded?.topic).toBe(topic);
      expect(decoded?.retain).toBe(retain);
    }
  });

  it('accepts signed retained show older than 5m while rejecting expired FX, unsigned, and wrong-room', async () => {
    const b64 = (x: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(x)));
    const curve = { name: 'ECDSA', namedCurve: 'P-256' } as const;
    const pair = await crypto.subtle.generateKey(curve, true, ['sign', 'verify']) as CryptoKeyPair;
    const verify = createVerifier(b64(await crypto.subtle.exportKey('raw', pair.publicKey)));
    const sign: Sign = async (p) => b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, pair.privateKey, new TextEncoder().encode(p)));

    const got: LiveCommand[] = [];
    make('room-auth-ret', got, { BroadcastChannel: null, WebSocket: FakeWebSocket as never, storage: null, verify });
    FakeWebSocket.last.onopen!();
    await flush();

    const oldTs = Date.now() - 10 * 60_000;
    const oldShow = createCommand({ type: 'show', action: 'celebrate' }, oldTs);
    const oldShowJson = JSON.stringify(oldShow);
    FakeWebSocket.last.emitPublish('klcc2027/live/room-auth-ret/show', { p: oldShowJson, sig: await sign(`room-auth-ret\n${oldShowJson}`) }, true);

    const oldSalvo = createCommand({ type: 'show', action: 'salvo' }, oldTs);
    const oldSalvoJson = JSON.stringify(oldSalvo);
    FakeWebSocket.last.emitPublish('klcc2027/live/room-auth-ret/events', { p: oldSalvoJson, sig: await sign(`room-auth-ret\n${oldSalvoJson}`) }, false);

    const unsignedShow = createCommand({ type: 'show', action: 'reset' });
    FakeWebSocket.last.emitPublish('klcc2027/live/room-auth-ret/show', unsignedShow, true);

    const wrongRoomShow = createCommand({ type: 'show', action: 'rehearse10' }, Date.now());
    const wrongRoomJson = JSON.stringify(wrongRoomShow);
    FakeWebSocket.last.emitPublish('klcc2027/live/room-auth-ret/show', { p: wrongRoomJson, sig: await sign(`other-room\n${wrongRoomJson}`) }, true);

    await flush();
    expect(got.map((c) => c.id)).toEqual([oldShow.id]);
  });

  it('drops older retained history on the same slot', async () => {
    const got: LiveCommand[] = [];
    make('room-mono', got, { BroadcastChannel: null, WebSocket: FakeWebSocket as never, storage: null });
    FakeWebSocket.last.onopen!();
    await flush();

    const newer = createCommand({ type: 'show', action: 'rehearse10' }, 2000);
    const older = createCommand({ type: 'show', action: 'reset' }, 1000);
    const newest = createCommand({ type: 'show', action: 'celebrate' }, 3000);
    FakeWebSocket.last.emitPublish('klcc2027/live/room-mono/show', newer, true);
    FakeWebSocket.last.emitPublish('klcc2027/live/room-mono/show', older, true);
    FakeWebSocket.last.emitPublish('klcc2027/live/room-mono/show', newest, true);
    expect(got.map((c) => c.id)).toEqual([newer.id, newest.id]);
  });

  it('replies to sync asks with signed envelopes, verifies state snaps, and suppresses duplicate replies', async () => {
    const b64 = (x: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(x)));
    const curve = { name: 'ECDSA', namedCurve: 'P-256' } as const;
    const pair = await crypto.subtle.generateKey(curve, true, ['sign', 'verify']) as CryptoKeyPair;
    const verify = createVerifier(b64(await crypto.subtle.exportKey('raw', pair.publicKey)));
    const sign: Sign = async (p) => b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, pair.privateKey, new TextEncoder().encode(p)));
    const wrap = async (room: string, cmd: LiveCommand) => {
      const p = JSON.stringify(cmd);
      return JSON.stringify({ p, sig: await sign(`${room}\n${p}`) });
    };

    // 1. Host replies fast with cached signed envelope on /state (retain=false)
    const hostSync = make('room-snap-sync', [], { BroadcastChannel: null, WebSocket: FakeWebSocket as never, storage: null, verify, sign });
    const hostWs = FakeWebSocket.last;
    hostWs.onopen!();
    await flush();
    const showCmd = createCommand({ type: 'show', action: 'rehearse10' }, Date.now());
    expect(await hostSync.publish(showCmd)).toBe(true);
    const sentBefore = hostWs.sent.length;
    hostWs.emitPublish('klcc2027/live/room-snap-sync/sync', { c: 'newcomer', ask: true }, false);
    await new Promise((r) => setTimeout(r, 220));
    const statePackets = hostWs.sent.slice(sentBefore).map((b) => decodeMqttPublish(b)).filter((m) => m?.topic === 'klcc2027/live/room-snap-sync/state');
    expect(statePackets).toHaveLength(1);
    expect(statePackets[0]!.retain).toBe(false);
    const stateMsg = JSON.parse(statePackets[0]!.payload) as { c: string; snap: string[] };
    expect(stateMsg.snap).toHaveLength(1);
    expect(JSON.parse(JSON.parse(stateMsg.snap[0]!).p).id).toBe(showCmd.id);

    // 2. Newcomer verifies signed entries from /state, delivers with retained:true, and drops unsigned/forged entries
    const got: { id: string; retained: boolean }[] = [];
    const viewerSync = createLiveSync('room-snap-new', (c, meta) => got.push({ id: c.id, retained: meta.retained }), {
      BroadcastChannel: null, WebSocket: FakeWebSocket as never, storage: null, verify,
    });
    open.push(viewerSync);
    const viewerWs = FakeWebSocket.last;
    viewerWs.onopen!();
    await flush();
    const validCmd = createCommand({ type: 'show', action: 'rehearse10' }, Date.now());
    const validWire = await wrap('room-snap-new', validCmd);
    const unsignedWire = JSON.stringify(createCommand({ type: 'show', action: 'celebrate' }, Date.now()));
    const wrongRoomWire = await wrap('other-room', createCommand({ type: 'show', action: 'reset' }, Date.now()));
    viewerWs.emitPublish('klcc2027/live/room-snap-new/state', { c: 'peer1', snap: [validWire, unsignedWire, wrongRoomWire] }, false);
    await flush();
    expect(got).toEqual([{ id: validCmd.id, retained: true }]);

    // 3. Viewer cancels its fallback reply when another peer already sent a matching snapshot
    const sentBeforeAsk = viewerWs.sent.length;
    viewerWs.emitPublish('klcc2027/live/room-snap-new/sync', { c: 'newcomer2', ask: true }, false);
    await new Promise((r) => setTimeout(r, 100));
    viewerWs.emitPublish('klcc2027/live/room-snap-new/state', { c: 'host-peer', snap: [validWire] }, false);
    await new Promise((r) => setTimeout(r, 1600));
    const dupStates = viewerWs.sent.slice(sentBeforeAsk).map((b) => decodeMqttPublish(b)).filter((m) => m?.topic === 'klcc2027/live/room-snap-new/state');
    expect(dupStates).toHaveLength(0);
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
