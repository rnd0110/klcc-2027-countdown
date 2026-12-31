import { describe, expect, it, vi } from 'vitest';
import { createEventBus } from '../src/core/PartyEventBus';
import { MemoryAdapter, MemoryHub } from '../src/core/SyncAdapter';

const pair = async (now = () => 1000) => {
  const hub = new MemoryHub();
  const a = createEventBus({ origin: 'a', now });
  const b = createEventBus({ origin: 'b', now });
  await a.attach(new MemoryAdapter(hub));
  await b.attach(new MemoryAdapter(hub));
  return { hub, a, b };
};

describe('PartyEventBus', () => {
  it('delivers locally and remotely with the same seed, never re-publishing', async () => {
    const { hub, a, b } = await pair();
    const seeds: number[] = [];
    const flags: boolean[] = [];
    for (const bus of [a, b]) bus.on('fx:brocade', (_p, m) => { seeds.push(m.seed); flags.push(m.remote); });
    a.dispatch('fx:brocade', {});
    expect(flags).toEqual([false, true]);
    expect(seeds[0]).toBe(seeds[1]);
    expect(hub.log).toHaveLength(1);
  });

  it('never transports local events', async () => {
    const { hub, a } = await pair();
    a.emit('ui:zen', { on: true });
    expect(hub.log).toHaveLength(0);
  });

  it('drops duplicates and stale effects', async () => {
    let t = 1000;
    const hub = new MemoryHub();
    const b = createEventBus({ origin: 'b', now: () => t });
    const peer = new MemoryAdapter(hub);
    await b.attach(peer);
    const fn = vi.fn();
    b.on('fx:airhorn', fn);
    const env = { v: 1 as const, id: 'x-1', type: 'fx:airhorn' as const, payload: {}, origin: 'x', at: 1000, seed: 1 };
    peer.receive(env);
    peer.receive(env);
    expect(fn).toHaveBeenCalledTimes(1);
    t = 7000;
    peer.receive({ ...env, id: 'x-2' });
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('rate limits launches to 8 per second', async () => {
    const { a, hub } = await pair();
    for (let i = 0; i < 20; i++) a.dispatch('fx:launch', { type: 'saturn', palette: 'rose', target: [0, 80, -25], hitsTower: false });
    expect(hub.log).toHaveLength(8);
  });

  it('unsubscribes', async () => {
    const { a } = await pair();
    const fn = vi.fn();
    a.on('ui:zen', fn)();
    a.emit('ui:zen', { on: true });
    expect(fn).not.toHaveBeenCalled();
  });
});
