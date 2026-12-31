import { describe, expect, it } from 'vitest';
import { createMagicCooldown, matchDanmakuMagic } from '../src/features/danmakuMagic';

describe('matchDanmakuMagic', () => {
  it('matches the 2027 category in Traditional, Simplified, English and Malay', () => {
    const expected = { kind: 'salvo', shell: 'mega', palette: 'champagne', count: 3, label: '2027' };
    expect(matchDanmakuMagic('2027')).toEqual(expected);
    expect(matchDanmakuMagic('新年快樂')).toEqual(expected);
    expect(matchDanmakuMagic('新年快乐')).toEqual(expected);
    expect(matchDanmakuMagic('HAPPY NEW YEAR')).toEqual(expected);
    expect(matchDanmakuMagic('Selamat Tahun Baru!')).toEqual(expected);
  });

  it('matches the KLCC category', () => {
    const expected = { kind: 'towerIgnite', intense: true, label: 'klcc' };
    expect(matchDanmakuMagic('KLCC')).toEqual(expected);
    expect(matchDanmakuMagic('雙子塔')).toEqual(expected);
    expect(matchDanmakuMagic('双子塔')).toEqual(expected);
    expect(matchDanmakuMagic('雙峰塔')).toEqual(expected);
    expect(matchDanmakuMagic('双峰塔')).toEqual(expected);
  });

  it('matches the boom category', () => {
    const expected = { kind: 'towerBarrage', count: 2, label: 'boom' };
    expect(matchDanmakuMagic('炸')).toEqual(expected);
    expect(matchDanmakuMagic('爆')).toEqual(expected);
    expect(matchDanmakuMagic('BOOM')).toEqual(expected);
    expect(matchDanmakuMagic('塌')).toEqual(expected);
  });

  it('matches the gold/fortune category', () => {
    const expected = { kind: 'salvo', shell: 'kamuro', palette: 'champagne', count: 4, label: 'gold' };
    expect(matchDanmakuMagic('發財')).toEqual(expected);
    expect(matchDanmakuMagic('发财')).toEqual(expected);
    expect(matchDanmakuMagic('暴富')).toEqual(expected);
    expect(matchDanmakuMagic('黃金')).toEqual(expected);
    expect(matchDanmakuMagic('黄金')).toEqual(expected);
    expect(matchDanmakuMagic('HUAT AH!')).toEqual(expected);
    expect(matchDanmakuMagic('發啊')).toEqual(expected);
    expect(matchDanmakuMagic('发啊')).toEqual(expected);
  });

  it('matches the wish category', () => {
    const expected = { kind: 'salvo', shell: 'strobe', palette: 'platinum', count: 3, label: 'wish' };
    expect(matchDanmakuMagic('許願')).toEqual(expected);
    expect(matchDanmakuMagic('许愿')).toEqual(expected);
    expect(matchDanmakuMagic('葡萄')).toEqual(expected);
    expect(matchDanmakuMagic('WISH')).toEqual(expected);
  });

  it('matches the firework category', () => {
    const expected = { kind: 'salvo', shell: 'crossette', palette: 'ember', count: 3, label: 'firework' };
    expect(matchDanmakuMagic('煙花')).toEqual(expected);
    expect(matchDanmakuMagic('烟花')).toEqual(expected);
    expect(matchDanmakuMagic('FIREWORK')).toEqual(expected);
  });

  it('is case-insensitive for English keywords', () => {
    expect(matchDanmakuMagic('klcc')).toEqual(matchDanmakuMagic('KLCC'));
    expect(matchDanmakuMagic('Boom')).toEqual(matchDanmakuMagic('BOOM'));
    expect(matchDanmakuMagic('wish')).toEqual(matchDanmakuMagic('WISH'));
    expect(matchDanmakuMagic('firework')).toEqual(matchDanmakuMagic('FIREWORK'));
    expect(matchDanmakuMagic('Happy New Year')).toEqual(matchDanmakuMagic('HAPPY NEW YEAR'));
  });

  it('matches keywords embedded in longer text and tolerates extra whitespace', () => {
    expect(matchDanmakuMagic('  新年快樂！！ ')?.label).toBe('2027');
    expect(matchDanmakuMagic('happy   new\tyear!')?.label).toBe('2027');
    expect(matchDanmakuMagic('wow 雙子塔 好靚')?.label).toBe('klcc');
  });

  it('returns null for ordinary text, empty text and whitespace', () => {
    expect(matchDanmakuMagic('')).toBeNull();
    expect(matchDanmakuMagic('   ')).toBeNull();
    expect(matchDanmakuMagic('hello everyone')).toBeNull();
    expect(matchDanmakuMagic('今天好開心')).toBeNull();
    expect(matchDanmakuMagic('哈哈哈')).toBeNull();
  });

  it('returns a fresh object each call so callers cannot mutate the rule table', () => {
    const a = matchDanmakuMagic('KLCC');
    if (a) (a as { label: string }).label = 'mutated';
    expect(matchDanmakuMagic('KLCC')).toEqual({ kind: 'towerIgnite', intense: true, label: 'klcc' });
  });
});

describe('createMagicCooldown', () => {
  it('uses a default cooldown of 1800ms', () => {
    const cd = createMagicCooldown();
    expect(cd.allow('2027', 0)).toBe(true);
    expect(cd.allow('2027', 1799)).toBe(false);
    expect(cd.allow('2027', 1800)).toBe(true);
  });

  it('blocks repeats of the same label within the cooldown window', () => {
    const cd = createMagicCooldown(1000);
    expect(cd.allow('boom', 0)).toBe(true);
    expect(cd.allow('boom', 500)).toBe(false);
    expect(cd.allow('boom', 999)).toBe(false);
    expect(cd.allow('boom', 1000)).toBe(true);
  });

  it('does not block a repeat after the window, and a blocked call does not extend the cooldown', () => {
    const cd = createMagicCooldown(1000);
    expect(cd.allow('wish', 0)).toBe(true);
    expect(cd.allow('wish', 900)).toBe(false);
    // The blocked attempt at 900 must not reset the timer, so 1000 is allowed.
    expect(cd.allow('wish', 1000)).toBe(true);
  });

  it('tracks each label independently', () => {
    const cd = createMagicCooldown(1000);
    expect(cd.allow('gold', 0)).toBe(true);
    expect(cd.allow('wish', 0)).toBe(true);
    expect(cd.allow('gold', 10)).toBe(false);
    expect(cd.allow('wish', 10)).toBe(false);
    expect(cd.allow('klcc', 10)).toBe(true);
  });

  it('reset clears all cooldowns', () => {
    const cd = createMagicCooldown(1000);
    expect(cd.allow('firework', 0)).toBe(true);
    expect(cd.allow('firework', 1)).toBe(false);
    cd.reset();
    expect(cd.allow('firework', 2)).toBe(true);
  });

  it('works with matchDanmakuMagic to throttle repeated keywords', () => {
    const cd = createMagicCooldown(1800);
    const fired: string[] = [];
    let now = 0;
    for (const text of ['煙花', 'FIREWORK', 'hello', '烟花']) {
      const effect = matchDanmakuMagic(text);
      if (effect && cd.allow(effect.label, now)) fired.push(effect.label);
      now += 600;
    }
    // t=0 fires; t=600 is throttled; t=1200 'hello' does not match;
    // t=1800 is exactly one cooldown after the first fire, so it fires again.
    expect(fired).toEqual(['firework', 'firework']);
  });
});
