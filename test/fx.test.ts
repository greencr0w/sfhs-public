import { describe, expect, it } from 'vitest';
import { AMBIENT_GAP, ambientPick, durationOf, glitchFor } from '../src/app/fx';
import { CUES, cueFor, playFor } from '../src/app/sound';

describe('screen glitches', () => {
  it('picks the strongest glitch for a batch of events', () => {
    expect(glitchFor(['hack-success'])).toBeNull();
    expect(glitchFor(['hack-failure'])).toEqual({ kind: 'tear', strength: 1 });
    expect(glitchFor(['alarmLoud', 'hack-failure'])).toEqual({ kind: 'glitch', strength: 2 });
    expect(glitchFor(['alarmSilent'])).toBeNull();
    expect(glitchFor(['threatHit'])).toEqual({ kind: 'glitch', strength: 3 });
    expect(glitchFor(['threatHit', 'cpZero'])).toEqual({ kind: 'static', strength: 3 });
  });

  it('keeps every glitch under a second', () => {
    for (const kind of ['static', 'glitch', 'tear'] as const) for (const s of [1, 2, 3] as const) expect(durationOf(kind, s)).toBeLessThan(1000);
  });

  it('spaces ambient glitches at least 10 seconds apart and keeps subtle ones light', () => {
    expect(AMBIENT_GAP.intense[0]).toBeGreaterThanOrEqual(10);
    expect(AMBIENT_GAP.subtle[0]).toBeGreaterThan(AMBIENT_GAP.intense[0]);
    for (let i = 0; i < 50; i++) expect(ambientPick('subtle').strength).toBe(1);
  });
});

describe('sound cues', () => {
  it('gives the new events their own sounds', () => {
    expect(cueFor('passwordBad')).toBe('denied');
    expect(cueFor('threatDeleted')).toBe('zap');
    expect(cueFor('traceTick')).toBe('ping');
    expect(cueFor('purgeWarning')).toBe('klaxon');
    expect(cueFor('session-start')).toBe('boot');
    expect(cueFor('cm-damage')).toBe('hit');
  });

  it('every cue is listed', () => {
    expect(new Set(CUES).size).toBe(CUES.length);
  });

  it('is silent outside a browser', () => {
    expect(() => playFor(['hack-success', 'note'])).not.toThrow();
  });
});
