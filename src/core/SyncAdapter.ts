import type { SharedEvents } from './PartyEventBus';

export type SyncEnvelope = { [K in keyof SharedEvents]: {
  v: 1; id: string; type: K; payload: SharedEvents[K]; origin: string; at: number; seed: number } }[keyof SharedEvents];

export interface SyncAdapter {
  readonly kind: 'local' | 'memory' | 'firebase';
  connect(onRemote: (e: SyncEnvelope) => void): Promise<void>;
  publish(e: SyncEnvelope): void;
  /** Milliseconds to add to Date.now(); 0 for local. Firebase: .info/serverTimeOffset. */
  clockOffset(): number;
  disconnect(): void;
}

export class LocalAdapter implements SyncAdapter {
  readonly kind = 'local' as const;
  async connect(): Promise<void> {}
  publish(): void {}
  clockOffset(): number { return 0; }
  disconnect(): void {}
}

/** In-process hub used by tests to stand in for a real transport. */
export class MemoryHub {
  private peers = new Set<MemoryAdapter>();
  readonly log: SyncEnvelope[] = [];
  join(a: MemoryAdapter): void { this.peers.add(a); }
  leave(a: MemoryAdapter): void { this.peers.delete(a); }
  broadcast(from: MemoryAdapter, e: SyncEnvelope): void {
    this.log.push(e);
    for (const p of this.peers) if (p !== from) p.receive(structuredClone(e));
  }
}

export class MemoryAdapter implements SyncAdapter {
  readonly kind = 'memory' as const;
  private handler: ((e: SyncEnvelope) => void) | null = null;
  constructor(private hub: MemoryHub, private offset = 0) {}
  async connect(onRemote: (e: SyncEnvelope) => void): Promise<void> { this.handler = onRemote; this.hub.join(this); }
  publish(e: SyncEnvelope): void { this.hub.broadcast(this, e); }
  receive(e: SyncEnvelope): void { this.handler?.(e); }
  clockOffset(): number { return this.offset; }
  disconnect(): void { this.hub.leave(this); this.handler = null; }
}
