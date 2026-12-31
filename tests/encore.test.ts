import { describe, expect, it, vi } from 'vitest';
import { CLOCK_AT, createCueRunner, isStaleAfterEncore, SHOW_AT } from '../src/core/encore';

const setup = () => {
  const early = vi.fn(), state = vi.fn(), late = vi.fn(), done = vi.fn();
  const runner = createCueRunner([
    { t: 1, kind: 'moment', run: early },
    { t: 1, kind: 'state', run: state },
    { t: 14, kind: 'moment', run: late },
  ], done);
  return { runner, early, state, late, done };
};

describe('00:30 cue runner', () => {
  it('does nothing before the show', () => {
    const t = setup();
    t.runner.update(SHOW_AT - 1);
    expect(t.state).not.toHaveBeenCalled();
  });
  it('gives a late joiner the state but not the missed effects', () => {
    const t = setup();
    t.runner.update(SHOW_AT + 14_200);
    expect(t.state).toHaveBeenCalledOnce();
    expect(t.early).not.toHaveBeenCalled();
    expect(t.late).toHaveBeenCalledOnce();
  });
  it('finishes once at 00:30 and never replays', () => {
    const t = setup();
    t.runner.update(CLOCK_AT);
    t.runner.update(CLOCK_AT + 5000);
    expect(t.done).toHaveBeenCalledOnce();
  });
});

describe('old host commands after the switch', () => {
  it('drops pre-show show and config commands only once the show has begun', () => {
    const old = { type: 'show', ts: SHOW_AT - 5000 };
    expect(isStaleAfterEncore(old, SHOW_AT - 1000)).toBe(false);
    expect(isStaleAfterEncore(old, SHOW_AT + 1000)).toBe(true);
    expect(isStaleAfterEncore({ type: 'config', ts: SHOW_AT - 5000 }, CLOCK_AT)).toBe(true);
  });
  it('keeps new commands, screens and danmaku', () => {
    expect(isStaleAfterEncore({ type: 'show', ts: CLOCK_AT }, CLOCK_AT + 1000)).toBe(false);
    expect(isStaleAfterEncore({ type: 'screens', ts: SHOW_AT - 5000 }, CLOCK_AT)).toBe(false);
    expect(isStaleAfterEncore({ type: 'danmaku', ts: SHOW_AT - 5000 }, CLOCK_AT)).toBe(false);
  });
});
