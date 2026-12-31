/** Scoped, cancellable timelines driven by one clock. Nothing fires unless `update` is called. */
interface Task { at: number; every: number; fn: () => void; scope: Scope; dead: boolean }

export class Scope {
  constructor(private owner: Scheduler, readonly name: string) {}
  after(seconds: number, fn: () => void): void { this.owner.add(this, seconds, 0, fn); }
  every(seconds: number, fn: () => void): void { this.owner.add(this, seconds, seconds, fn); }
  cancel(): void { this.owner.cancel(this); }
}

export class Scheduler {
  private tasks: Task[] = [];
  private nowMs: number;
  constructor(private clock: () => number = () => performance.now()) { this.nowMs = clock(); }

  scope(name: string): Scope { return new Scope(this, name); }

  add(scope: Scope, seconds: number, every: number, fn: () => void): void {
    this.tasks.push({ at: this.clock() + seconds * 1000, every: every * 1000, fn, scope, dead: false });
  }

  cancel(scope: Scope): void {
    for (const t of this.tasks) if (t.scope === scope) t.dead = true;
    this.tasks = this.tasks.filter((t) => !t.dead);
  }

  get pending(): number { return this.tasks.length; }

  update(now = this.clock()): void {
    this.nowMs = now;
    const due = this.tasks.filter((t) => t.at <= this.nowMs).sort((a, b) => a.at - b.at);
    for (const t of due) {
      if (t.dead) continue;
      if (t.every) {
        // never replay a backlog after a throttled tab
        t.at = Math.max(t.at + t.every, this.nowMs + t.every * 0.5);
      } else t.dead = true;
      try { t.fn(); } catch (err) { console.error(`[scheduler:${t.scope.name}]`, err); }
    }
    this.tasks = this.tasks.filter((t) => !t.dead);
  }
}
