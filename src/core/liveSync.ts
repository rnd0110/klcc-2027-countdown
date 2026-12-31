import { isYouTubeId } from '../features/youtubeId';
import type { Sign, Verify } from './adminAuth';

export type ScreenSlot = 'left' | 'center' | 'right';
export type ScreenSource =
  | { kind: 'youtube'; videoId: string }
  | { kind: 'eq' }
  | { kind: 'image'; url: string };
export type StageScreensState = { mode: 'sync' | 'independent'; left: ScreenSource; center: ScreenSource; right: ScreenSource };

export const SHOW_ACTIONS = ['rehearse10', 'celebrate', 'reset', 'salvo', 'landmarks', 'sparks', 'bombKlcc', 'rebuildKlcc', 'overdriveOn', 'overdriveOff', 'grapes36', 'grapes12', 'grapesStop'] as const;
export type ShowAction = (typeof SHOW_ACTIONS)[number];

export type LiveCommand =
  | { id: string; ts: number; type: 'screens'; state: StageScreensState }
  | { id: string; ts: number; type: 'show'; action: ShowAction }
  | { id: string; ts: number; type: 'danmaku'; text: string; pinned?: boolean }
  | { id: string; ts: number; type: 'config'; title?: string; headline?: string; targetTime?: number };

export type LiveCommandBody = LiveCommand extends infer C ? (C extends LiveCommand ? Omit<C, 'id' | 'ts'> : never) : never;
export type LiveStatus = 'connecting' | 'online' | 'offline';

export const DEFAULT_ROOM = 'klcc2027-main';
export const MAX_IMAGE_URL = 1000;
export const REHEARSE_LEAD_MS = 10_400;
export type RetainedSlot = 'screens' | 'config' | 'show' | 'overdrive' | 'grapes';

export function retainedSlot(cmd: LiveCommand): RetainedSlot | null {
  if (cmd.type === 'screens' || cmd.type === 'config') return cmd.type;
  if (cmd.type === 'show') {
    if (cmd.action === 'rehearse10' || cmd.action === 'celebrate' || cmd.action === 'reset') return 'show';
    if (cmd.action === 'overdriveOn' || cmd.action === 'overdriveOff') return 'overdrive';
    if (cmd.action === 'grapes36' || cmd.action === 'grapes12' || cmd.action === 'grapesStop') return 'grapes';
  }
  return null;
}

const MAX_DANMAKU = 500;
export const BEAT_MS = 20_000;
const GONE_MS = 50_000;
/** A signed button press older than this is a replay (the margin covers phone clock drift). */
const SIGNED_MAX_AGE_MS = 5 * 60_000;
const SEEN_LIMIT = 200;
/** The public relay silently discards messages that arrive in a burst, so they are spaced out, never refused. */
const SEND_GAP_MS = 150;
/** Public MQTT-over-WSS broker: browser-friendly (no Origin 403) and reliably retains state across all slots. */
export const MQTT_BROKER_URL = 'wss://broker.hivemq.com:8884/mqtt';

export function resolveRoomId(search: string): string {
  const room = (new URLSearchParams(search).get('room') ?? '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
  return room.length >= 2 ? room : DEFAULT_ROOM;
}

export function createCommand(body: LiveCommandBody, now = Date.now()): LiveCommand {
  return { ...body, id: `${now.toString(36)}-${Math.random().toString(36).slice(2, 10)}`, ts: now } as LiveCommand;
}

/** `preset:<name>` (a built-in poster) or an http(s) address. */
export function isImageUrl(v: unknown): v is string {
  if (typeof v !== 'string' || v.length > MAX_IMAGE_URL) return false;
  if (/^preset:[a-z0-9-]+$/.test(v)) return true;
  try { return /^https?:$/.test(new URL(v).protocol); } catch { return false; }
}

function parseSource(v: unknown): ScreenSource | null {
  if (!v || typeof v !== 'object') return null;
  const s = v as Record<string, unknown>;
  if (s.kind === 'eq') return { kind: 'eq' };
  if (s.kind === 'youtube' && isYouTubeId(s.videoId)) return { kind: 'youtube', videoId: s.videoId };
  if (s.kind === 'image' && isImageUrl(s.url)) return { kind: 'image', url: s.url };
  return null;
}

export function parseScreensState(v: unknown): StageScreensState | null {
  if (!v || typeof v !== 'object') return null;
  const s = v as Record<string, unknown>;
  const left = parseSource(s.left), center = parseSource(s.center), right = parseSource(s.right);
  if ((s.mode !== 'sync' && s.mode !== 'independent') || !left || !center || !right) return null;
  return { mode: s.mode, left, center, right };
}

const isChatter = (c: LiveCommand) => c.type === 'danmaku' && !c.pinned;

/** Treats the input as untrusted: the public topic can be written by anyone who knows the room. */
export function parseCommand(raw: unknown): LiveCommand | null {
  let data = raw;
  if (typeof data === 'string') {
    try { data = JSON.parse(data); } catch { return null; }
  }
  if (!data || typeof data !== 'object') return null;
  const d = data as Record<string, unknown>;
  const { id, ts } = d;
  if (typeof id !== 'string' || !id || id.length > 80 || typeof ts !== 'number' || !Number.isFinite(ts)) return null;
  if (d.type === 'screens') {
    const state = parseScreensState(d.state);
    return state && { id, ts, type: 'screens', state };
  }
  if (d.type === 'show') {
    const action = SHOW_ACTIONS.find((a) => a === d.action);
    return action ? { id, ts, type: 'show', action } : null;
  }
  if (d.type === 'danmaku') {
    if (typeof d.text !== 'string' || !d.text.trim()) return null;
    return { id, ts, type: 'danmaku', text: d.text.slice(0, MAX_DANMAKU), ...(d.pinned === true && { pinned: true }) };
  }
  if (d.type === 'config') {
    const out: LiveCommand = { id, ts, type: 'config' };
    if (typeof d.title === 'string' && d.title.trim()) out.title = d.title.trim().slice(0, 60);
    if (typeof d.headline === 'string' && d.headline.trim()) out.headline = d.headline.trim().slice(0, 60);
    if (typeof d.targetTime === 'number' && Number.isFinite(d.targetTime) && d.targetTime > 0) out.targetTime = d.targetTime;
    return Object.keys(out).length > 3 ? out : null;
  }
  return null;
}

// ───────── minimal MQTT 3.1.1 wire codec (QoS 0, retained + live) ─────────
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function concatBytes(...chunks: Uint8Array[]): Uint8Array<ArrayBuffer> {
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Uint8Array(new ArrayBuffer(total));
  let off = 0;
  for (const c of chunks) { out.set(c, off); off += c.length; }
  return out;
}

function encodeString(s: string): Uint8Array<ArrayBuffer> {
  const bytes = encoder.encode(s);
  return concatBytes(new Uint8Array([(bytes.length >> 8) & 0xff, bytes.length & 0xff]), bytes);
}

function encodeLength(n: number): Uint8Array<ArrayBuffer> {
  const out: number[] = [];
  let v = n;
  do {
    let digit = v & 0x7f;
    v >>= 7;
    if (v > 0) digit |= 0x80;
    out.push(digit);
  } while (v > 0);
  return new Uint8Array(out);
}

function packet(header: number, body: Uint8Array): Uint8Array<ArrayBuffer> {
  return concatBytes(new Uint8Array([header]), encodeLength(body.length), body);
}

export function mqttConnectPacket(clientId: string, keepAlive = 30): Uint8Array<ArrayBuffer> {
  const body = concatBytes(
    encodeString('MQTT'),
    new Uint8Array([4, 2, (keepAlive >> 8) & 0xff, keepAlive & 0xff]),
    encodeString(clientId),
  );
  return packet(0x10, body);
}

export function mqttSubscribePacket(packetId: number, topicFilter: string): Uint8Array<ArrayBuffer> {
  const body = concatBytes(
    new Uint8Array([(packetId >> 8) & 0xff, packetId & 0xff]),
    encodeString(topicFilter),
    new Uint8Array([0]),
  );
  return packet(0x82, body);
}

export function mqttPublishPacket(topic: string, payload: string, retain: boolean): Uint8Array<ArrayBuffer> {
  const body = concatBytes(encodeString(topic), encoder.encode(payload));
  return packet(retain ? 0x31 : 0x30, body);
}

const MQTT_PINGREQ = new Uint8Array(new ArrayBuffer(2));
MQTT_PINGREQ[0] = 0xc0;

export function decodeMqttPublish(bytes: Uint8Array): { topic: string; payload: string; retain: boolean } | null {
  if (bytes.length < 4 || (bytes[0]! >> 4) !== 3) return null;
  const retain = (bytes[0]! & 0x01) === 1;
  const qos = (bytes[0]! >> 1) & 0x03;
  let pos = 1;
  let mult = 1;
  let remLen = 0;
  let digit = 0;
  do {
    if (pos >= bytes.length) return null;
    digit = bytes[pos++]!;
    remLen += (digit & 0x7f) * mult;
    mult *= 128;
  } while ((digit & 0x80) !== 0);
  const end = Math.min(bytes.length, pos + remLen);
  if (pos + 2 > end) return null;
  const topicLen = (bytes[pos]! << 8) | bytes[pos + 1]!;
  pos += 2;
  if (pos + topicLen > end) return null;
  const topic = decoder.decode(bytes.subarray(pos, pos + topicLen));
  pos += topicLen;
  if (qos > 0) pos += 2;
  if (pos > end) return null;
  return { topic, payload: decoder.decode(bytes.subarray(pos, end)), retain };
}

/** A broker may pack several packets into one frame, or split one across two. */
export function splitMqttPackets(bytes: Uint8Array): { packets: Uint8Array[]; rest: Uint8Array } {
  const packets: Uint8Array[] = [];
  let start = 0;
  while (start < bytes.length) {
    let pos = start + 1;
    let mult = 1;
    let len = 0;
    let digit = 0x80;
    while (digit & 0x80 && pos < bytes.length && pos - start <= 4) {
      digit = bytes[pos++]!;
      len += (digit & 0x7f) * mult;
      mult *= 128;
    }
    if (digit & 0x80 || pos + len > bytes.length) break;
    packets.push(bytes.subarray(start, pos + len));
    start = pos + len;
  }
  return { packets, rest: bytes.slice(start) };
}

/** Transports, replaceable in tests. `null` switches one off. */
export interface LiveSyncEnv {
  BroadcastChannel?: typeof BroadcastChannel | null;
  WebSocket?: typeof WebSocket | null;
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
  brokerUrl?: string;
  /** When set, everything except plain audience danmaku must carry the host's signature. */
  verify?: Verify;
  sign?: Sign;
  /** `viewer` is counted as online; `watch` (the console) only reads the number. */
  presence?: 'viewer' | 'watch';
}

export interface LiveSyncChannel {
  roomId: string;
  /** Resolves true when the public relay accepted the command; local delivery happens regardless. */
  publish(cmd: LiveCommand): Promise<boolean>;
  onStatus(fn: (status: LiveStatus) => void): () => void;
  /** Viewers in the room right now; `null` while not connected. */
  onOnline(fn: (count: number | null) => void): () => void;
  close(): void;
}

const defaultStorage = (): Storage | null => {
  try { return typeof window === 'undefined' ? null : window.localStorage; } catch { return null; }
};

export function createLiveSync(
  roomId: string,
  onCommand: (cmd: LiveCommand, meta: { retained: boolean }) => void,
  env: LiveSyncEnv = {},
): LiveSyncChannel {
  const BC = env.BroadcastChannel !== undefined ? env.BroadcastChannel : globalThis.BroadcastChannel;
  const WS = env.WebSocket !== undefined ? env.WebSocket : globalThis.WebSocket;
  const storage = env.storage !== undefined ? env.storage : defaultStorage();
  const brokerUrl = env.brokerUrl ?? MQTT_BROKER_URL;
  const snapshotKey = `klcc-live-screens-${roomId}`;
  const topicBase = `klcc2027/live/${roomId}`;
  const seen = new Set<string>();
  /** Kept apart, so a flood of danmaku cannot push a signed command out and let it be replayed. */
  const seenSigned = new Set<string>();
  /** Newest timestamp applied per retained slot, so history never overwrites something newer. */
  const applied: Record<RetainedSlot, number> = { screens: 0, config: 0, show: 0, overdrive: 0, grapes: 0 };
  /** Newest verified wire envelope per retained slot, replayed when a newcomer asks for state. */
  const latestWire: Partial<Record<RetainedSlot, { ts: number; wire: string }>> = {};
  const cacheWire = (cmd: LiveCommand, wire: string) => {
    const slot = retainedSlot(cmd);
    if (slot && cmd.ts >= (latestWire[slot]?.ts ?? 0)) latestWire[slot] = { ts: cmd.ts, wire };
  };
  const statusFns = new Set<(s: LiveStatus) => void>();
  let status: LiveStatus = WS ? 'connecting' : 'offline';
  let closed = false;

  const setStatus = (s: LiveStatus) => {
    if (s === status) return;
    status = s;
    for (const fn of statusFns) fn(s);
  };
  const seenIn = (cmd: LiveCommand) => (isChatter(cmd) ? seen : seenSigned);
  const remember = (cmd: LiveCommand) => {
    const set = seenIn(cmd);
    set.add(cmd.id);
    if (set.size > SEEN_LIMIT) set.delete(set.values().next().value as string);
  };
  const snapshot = (cmd: LiveCommand, wire: string) => {
    if (cmd.type !== 'screens') return;
    try { storage?.setItem(snapshotKey, wire); } catch { /* private mode */ }
  };
  const deliver = (cmd: LiveCommand | null, wire: string, history = false) => {
    if (closed || !cmd || seenIn(cmd).has(cmd.id)) return;
    const slot = retainedSlot(cmd);
    if (slot) {
      if (history && cmd.ts <= applied[slot]) return;
      if (cmd.ts > applied[slot]) applied[slot] = cmd.ts;
    }
    remember(cmd);
    cacheWire(cmd, wire);
    snapshot(cmd, wire);
    try { onCommand(cmd, { retained: history }); } catch (err) { console.error('[liveSync]', err); }
  };

  /** Signature checks are asynchronous; the chain keeps signed commands in arrival order. */
  let checking: Promise<void> = Promise.resolve();
  const receive = (wire: unknown, history = false) => {
    if (typeof wire !== 'string') return;
    let data: { p?: unknown; sig?: unknown } | null = null;
    try { data = JSON.parse(wire); } catch { return; }
    if (!env.verify) return deliver(parseCommand(data), wire, history);
    if (data && typeof data.p === 'string' && typeof data.sig === 'string') {
      const { p, sig } = data as { p: string; sig: string };
      checking = checking.then(async () => {
        if (!(await env.verify!(`${roomId}\n${p}`, sig))) return;
        const cmd = parseCommand(p);
        const retained = !!cmd && retainedSlot(cmd) !== null;
        if (cmd && !retained && Math.abs(Date.now() - cmd.ts) > SIGNED_MAX_AGE_MS) return;
        deliver(cmd, wire, history);
      });
      return;
    }
    const cmd = parseCommand(data);
    if (cmd && isChatter(cmd)) deliver(cmd, wire, history);
  };

  // ───── who is here ─────
  const me = `klcc_${Math.random().toString(36).slice(2, 10)}`;
  const others = new Map<string, number>();
  const onlineFns = new Set<(n: number | null) => void>();
  let online: number | null = null;
  let lastBeat = 0;
  let beatTimer: ReturnType<typeof setInterval> | null = null;
  let replyTimer: ReturnType<typeof setTimeout> | null = null;

  const setOnline = (n: number | null) => {
    if (n === online) return;
    online = n;
    for (const fn of onlineFns) fn(n);
  };
  const recount = () => {
    for (const [id, at] of others) if (Date.now() - at > GONE_MS) others.delete(id);
    setOnline(others.size + (env.presence === 'viewer' ? 1 : 0));
  };
  const announce = (extra: { bye?: true; ask?: true } = {}) => {
    if (!socket || !ready || socket.readyState !== 1) return;
    lastBeat = Date.now();
    try { socket.send(mqttPublishPacket(`${topicBase}/presence`, JSON.stringify({ c: me, ...extra }), false)); } catch { /* dropping */ }
  };
  const heard = (payload: string) => {
    let m: { c?: unknown; bye?: unknown; ask?: unknown };
    try { m = JSON.parse(payload); } catch { return; }
    if (!m || typeof m.c !== 'string' || !m.c || m.c.length > 40 || m.c === me) return;
    if (m.bye) others.delete(m.c);
    else {
      const stranger = m.ask === true || !others.has(m.c);
      if (!m.ask) others.set(m.c, Date.now());
      // answer a newcomer soon, so it does not wait a whole beat to see us
      if (stranger && env.presence === 'viewer' && !replyTimer && Date.now() - lastBeat > 3000) {
        replyTimer = setTimeout(() => { replyTimer = null; announce(); }, 300 + Math.random() * 1500);
      }
    }
    recount();
  };
  const startPresence = () => {
    if (!env.presence) return;
    if (beatTimer) clearInterval(beatTimer);
    announce(env.presence === 'watch' ? { ask: true } : {});
    recount();
    beatTimer = setInterval(() => {
      if (env.presence === 'viewer') announce();
      recount();
    }, BEAT_MS);
  };
  const stopPresence = () => {
    if (beatTimer) { clearInterval(beatTimer); beatTimer = null; }
    if (replyTimer) { clearTimeout(replyTimer); replyTimer = null; }
    others.clear();
    setOnline(null);
  };
  const leave = () => { if (env.presence === 'viewer') announce({ bye: true }); };
  const back = () => { if (env.presence === 'viewer') announce(); };
  if (env.presence) {
    globalThis.addEventListener?.('pagehide', leave);
    globalThis.addEventListener?.('pageshow', back);
  }

  let channel: BroadcastChannel | null = null;
  try {
    if (BC) {
      channel = new BC(`klcc-live-${roomId}`);
      channel.onmessage = (e) => receive(e.data);
    }
  } catch { channel = null; }

  let socket: WebSocket | null = null;
  let ready = false;
  let pingTimer: ReturnType<typeof setInterval> | null = null;
  let pongTimer: ReturnType<typeof setTimeout> | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let askTimer: ReturnType<typeof setTimeout> | null = null;
  let snapReplyTimer: ReturnType<typeof setTimeout> | null = null;
  let lastSnapAt = 0;
  const pending: { topic: string; payload: string; retain: boolean; resolve: (ok: boolean) => void }[] = [];

  const clearSyncTimers = () => {
    if (askTimer) { clearTimeout(askTimer); askTimer = null; }
    if (snapReplyTimer) { clearTimeout(snapReplyTimer); snapReplyTimer = null; }
  };
  const onSyncAsk = (payload: string) => {
    let m: { c?: unknown; ask?: unknown };
    try { m = JSON.parse(payload); } catch { return; }
    if (!m || m.ask !== true || m.c === me) return;
    if (!Object.keys(latestWire).length || snapReplyTimer || Date.now() - lastSnapAt < 1500) return;
    const delay = env.sign ? 50 + Math.random() * 100 : 500 + Math.random() * 1000;
    snapReplyTimer = setTimeout(() => {
      snapReplyTimer = null;
      if (!socket || !ready || socket.readyState !== 1) return;
      lastSnapAt = Date.now();
      const snap = Object.values(latestWire).map((x) => x.wire);
      try { socket.send(mqttPublishPacket(`${topicBase}/state`, JSON.stringify({ c: me, snap }), false)); } catch { /* dropping */ }
    }, delay);
  };
  const onStateSnap = (payload: string) => {
    let m: { c?: unknown; snap?: unknown };
    try { m = JSON.parse(payload); } catch { return; }
    if (!m || m.c === me || !Array.isArray(m.snap)) return;
    const wires = m.snap.filter((w): w is string => typeof w === 'string').slice(0, 8);
    const ours = Object.values(latestWire);
    if (ours.length && ours.every((entry) => wires.includes(entry.wire))) {
      lastSnapAt = Date.now();
      if (snapReplyTimer) { clearTimeout(snapReplyTimer); snapReplyTimer = null; }
    }
    for (const w of wires) receive(w, true);
  };

  const clearPong = () => {
    if (pongTimer) { clearTimeout(pongTimer); pongTimer = null; }
  };
  const sendPing = (ws: WebSocket) => {
    if (socket !== ws || !ready || ws.readyState !== 1) return;
    try { ws.send(MQTT_PINGREQ); } catch { return; }
    if (!pongTimer) {
      pongTimer = setTimeout(() => {
        pongTimer = null;
        if (socket === ws) {
          try { ws.close(); } catch { /* ignore */ }
        }
      }, 6000);
    }
  };

  let nextSlot = 0;
  const myTurn = (): Promise<void> | null => {
    const at = Math.max(Date.now(), nextSlot);
    nextSlot = at + SEND_GAP_MS;
    const wait = at - Date.now();
    return wait > 0 ? new Promise((r) => setTimeout(r, wait)) : null;
  };

  const topicFor = (cmd: LiveCommand) => {
    const slot = retainedSlot(cmd);
    return slot ? { topic: `${topicBase}/${slot}`, retain: true } : { topic: `${topicBase}/events`, retain: false };
  };

  const flushPending = () => {
    if (!socket || !ready || socket.readyState !== 1) return;
    while (pending.length) {
      const item = pending.shift()!;
      try {
        socket.send(mqttPublishPacket(item.topic, item.payload, item.retain));
        item.resolve(true);
      } catch {
        item.resolve(false);
      }
    }
  };

  const failPending = () => {
    while (pending.length) pending.shift()!.resolve(false);
  };

  const connect = () => {
    if (closed || !WS) return;
    setStatus('connecting');
    try {
      const ws = new WS(brokerUrl, ['mqtt']);
      ws.binaryType = 'arraybuffer';
      socket = ws;
      let rest: Uint8Array = new Uint8Array(0);
      ws.onopen = () => {
        if (closed || socket !== ws) return;
        ws.send(mqttConnectPacket(`${me}_${Date.now().toString(36)}`, 30));
      };
      ws.onmessage = (e) => {
        if (closed || socket !== ws) return;
        const bytes = e.data instanceof ArrayBuffer ? new Uint8Array(e.data)
          : ArrayBuffer.isView(e.data) ? new Uint8Array(e.data.buffer, e.data.byteOffset, e.data.byteLength)
            : null;
        if (!bytes || !bytes.length) return;
        const split = splitMqttPackets(rest.length ? concatBytes(rest, bytes) : bytes);
        rest = split.rest;
        split.packets.forEach(handlePacket);
      };
      const handlePacket = (bytes: Uint8Array) => {
        clearPong();
        const type = bytes[0]! >> 4;
        if (type === 2) {
          // CONNACK
          if (bytes[3] === 0) {
            ready = true;
            ws.send(mqttSubscribePacket(1, `${topicBase}/+`));
            setStatus('online');
            flushPending();
            startPresence();
            if (askTimer) clearTimeout(askTimer);
            askTimer = setTimeout(() => {
              askTimer = null;
              if (socket === ws && ready && ws.readyState === 1) {
                try { ws.send(mqttPublishPacket(`${topicBase}/sync`, JSON.stringify({ c: me, ask: true }), false)); } catch { /* dropping */ }
              }
            }, 250);
            if (pingTimer) clearInterval(pingTimer);
            pingTimer = setInterval(() => sendPing(ws), 25000);
          } else {
            ws.close();
          }
        } else if (type === 3) {
          const pub = decodeMqttPublish(bytes);
          if (pub?.topic === `${topicBase}/presence`) heard(pub.payload);
          else if (pub?.topic === `${topicBase}/sync`) onSyncAsk(pub.payload);
          else if (pub?.topic === `${topicBase}/state`) onStateSnap(pub.payload);
          else if (pub) receive(pub.payload, pub.retain);
        }
      };
      const onDrop = () => {
        if (socket !== ws) return;
        ready = false;
        clearPong();
        clearSyncTimers();
        if (pingTimer) { clearInterval(pingTimer); pingTimer = null; }
        failPending();
        stopPresence();
        setStatus('offline');
        if (!closed && !reconnectTimer) {
          reconnectTimer = setTimeout(() => { reconnectTimer = null; connect(); }, 3000);
        }
      };
      ws.onerror = onDrop;
      ws.onclose = onDrop;
    } catch {
      setStatus('offline');
    }
  };

  const onVisible = () => {
    if (closed || globalThis.document?.visibilityState !== 'visible') return;
    if (!socket || socket.readyState > 1) {
      if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
      connect();
    } else if (ready && socket.readyState === 1) {
      sendPing(socket);
    }
  };

  if (WS) {
    globalThis.document?.addEventListener?.('visibilitychange', onVisible);
    connect();
  }

  queueMicrotask(() => {
    try { receive(storage?.getItem(snapshotKey), true); } catch { /* blocked storage */ }
  });

  return {
    roomId,
    async publish(cmd) {
      if (closed) return false;
      const body = JSON.stringify(cmd);
      let wire = body;
      if (env.verify && !isChatter(cmd)) {
        if (!env.sign) return false;
        wire = JSON.stringify({ p: body, sig: await env.sign(`${roomId}\n${body}`) });
        if (closed) return false;
      }
      remember(cmd);
      const slot = retainedSlot(cmd);
      if (slot && cmd.ts > applied[slot]) applied[slot] = cmd.ts;
      cacheWire(cmd, wire);
      snapshot(cmd, wire);
      try { channel?.postMessage(wire); } catch { /* closed */ }
      if (!WS) return false;
      const turn = isChatter(cmd) ? myTurn() : null;
      if (turn) await turn;
      if (closed) return false;
      const { topic, retain } = topicFor(cmd);
      const payload = wire;
      if (socket && ready && socket.readyState === 1) {
        try {
          socket.send(mqttPublishPacket(topic, payload, retain));
          return true;
        } catch {
          return false;
        }
      }
      return new Promise<boolean>((resolve) => {
        pending.push({ topic, payload, retain, resolve });
        if (!socket) connect();
        setTimeout(() => {
          const idx = pending.findIndex((p) => p.resolve === resolve);
          if (idx >= 0) { pending.splice(idx, 1); resolve(false); }
        }, 4000);
      });
    },
    onStatus(fn) {
      statusFns.add(fn);
      fn(status);
      return () => void statusFns.delete(fn);
    },
    onOnline(fn) {
      onlineFns.add(fn);
      fn(online);
      return () => void onlineFns.delete(fn);
    },
    close() {
      leave();
      globalThis.removeEventListener?.('pagehide', leave);
      globalThis.removeEventListener?.('pageshow', back);
      globalThis.document?.removeEventListener?.('visibilitychange', onVisible);
      stopPresence();
      onlineFns.clear();
      closed = true;
      ready = false;
      clearPong();
      clearSyncTimers();
      if (pingTimer) { clearInterval(pingTimer); pingTimer = null; }
      if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
      failPending();
      statusFns.clear();
      try { socket?.close(); } catch { /* ignore */ }
      socket = null;
      channel?.close();
    },
  };
}
