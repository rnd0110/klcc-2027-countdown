import { describe, expect, it } from 'vitest';
import { mqttPublishPacket, splitMqttPackets, decodeMqttPublish } from '../src/core/liveSync';
import { createRateLimiter } from '../src/core/rateLimit';

describe('audience danmaku sync', () => {
  it('limits to a burst, then refills', () => {
    let t = 0;
    const allow = createRateLimiter(3, 2000, () => t);
    expect([allow(), allow(), allow(), allow()]).toEqual([true, true, true, false]);
    t = 2000;
    expect([allow(), allow()]).toEqual([true, false]);
  });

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
