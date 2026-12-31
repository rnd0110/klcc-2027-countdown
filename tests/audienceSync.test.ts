import { describe, expect, it } from 'vitest';
import { createVerifier, type Sign } from '../src/core/adminAuth';
import { ADMIN_PRIVATE_KEY } from '../src/core/adminKey';
import {
  createCommand, createLiveSync, decodeMqttPublish, mqttPublishPacket, splitMqttPackets, type LiveCommand,
} from '../src/core/liveSync';
import { parseAudienceDanmaku } from '../src/features/Danmaku';
import { CURATED_GIFS } from '../src/features/gifs';

describe('mqtt framing', () => {
  it('reads every packet in a frame and keeps a split one for the next', () => {
    const a = mqttPublishPacket('t/events', 'one', false);
    const b = mqttPublishPacket('t/events', 'x'.repeat(200), false);
    const joined = new Uint8Array([...a, ...b]);
    const first = splitMqttPackets(joined.subarray(0, a.length + 2));
    expect(first.packets.map((p) => decodeMqttPublish(p)?.payload)).toEqual(['one']);
    const second = splitMqttPackets(new Uint8Array([...first.rest, ...joined.subarray(a.length + 2)]));
    expect(second.packets.map((p) => decodeMqttPublish(p)?.payload)).toEqual(['x'.repeat(200)]);
    expect(second.rest.length).toBe(0);
  });
});

const b64 = (x: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(x)));

describe('host-only control', () => {
  const host = async () => {
    const curve = { name: 'ECDSA', namedCurve: 'P-256' };
    const pair = await crypto.subtle.generateKey(curve, true, ['sign', 'verify']) as CryptoKeyPair;
    const verify = createVerifier(b64(await crypto.subtle.exportKey('raw', pair.publicKey)));
    const sign: Sign = async (p) => b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, pair.privateKey, new TextEncoder().encode(p)));
    return { sign, verify };
  };
  const wait = () => new Promise((r) => setTimeout(r, 60));
  const env = { WebSocket: null, storage: null };

  it('viewers obey signed commands, not unsigned ones, and still get audience danmaku', async () => {
    const { sign, verify } = await host();
    const got: LiveCommand[] = [];
    const viewer = createLiveSync('auth-room', (c) => got.push(c), { ...env, verify });
    const admin = createLiveSync('auth-room', () => {}, { ...env, verify, sign });
    const intruder = new BroadcastChannel('klcc-live-auth-room');
    intruder.postMessage(JSON.stringify(createCommand({ type: 'show', action: 'celebrate' })));
    intruder.postMessage(JSON.stringify(createCommand({ type: 'danmaku', text: 'fake host', pinned: true })));
    const signedByOther = (await host()).sign;
    const p = JSON.stringify(createCommand({ type: 'show', action: 'reset' }));
    intruder.postMessage(JSON.stringify({ p, sig: await signedByOther(p) }));
    const old = JSON.stringify(createCommand({ type: 'show', action: 'salvo' }, Date.now() - 3_600_000));
    intruder.postMessage(JSON.stringify({ p: old, sig: await sign(`auth-room\n${old}`) }));
    // genuinely signed by the host, but for another room
    const elsewhere = JSON.stringify(createCommand({ type: 'show', action: 'celebrate' }));
    intruder.postMessage(JSON.stringify({ p: elsewhere, sig: await sign(`other-room\n${elsewhere}`) }));
    intruder.postMessage(JSON.stringify(createCommand({ type: 'danmaku', text: 'hi' })));
    await admin.publish(createCommand({ type: 'show', action: 'sparks' }));
    await wait();
    expect(got.map((c) => (c.type === 'show' ? c.action : c.type === 'danmaku' ? c.text : c.type)).sort()).toEqual(['hi', 'sparks']);
    viewer.close(); admin.close(); intruder.close();
  });

  it('ships a locked key that a wrong password does not open', async () => {
    const { unlockSigner } = await import('../src/core/adminAuth');
    await expect(unlockSigner('wrong', ADMIN_PRIVATE_KEY)).rejects.toThrow();
  });
});

describe('audience pictures', () => {
  it('keeps built-in GIFs and drops any other picture', () => {
    const ok = CURATED_GIFS[0]!.url;
    expect(parseAudienceDanmaku(`gif:${ok} hi`)).toEqual({ gifUrl: ok, text: 'hi' });
    expect(parseAudienceDanmaku('gif:https://evil.test/a.gif hi')).toEqual({ gifUrl: null, text: 'hi' });
    expect(parseAudienceDanmaku('https://evil.test/a.png')).toEqual({ gifUrl: null, text: '' });
    expect(parseAudienceDanmaku(`gif:${ok}?x=1`).gifUrl).toBeNull();
  });
});
