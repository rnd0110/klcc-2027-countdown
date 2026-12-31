import { describe, expect, it, vi } from 'vitest';
import { CLOCK_AT, createCueRunner, SHOW_AT } from '../src/core/encore';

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
