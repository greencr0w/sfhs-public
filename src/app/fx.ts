/**
 * Screen glitches: intermittent static and signal glitches. Anything can ask for
 * one with trigger(); the GlitchLayer in App draws it if the person has screen
 * effects on and Reduce motion off. Kept short (under a second) and dim, with
 * no bright full-screen flashes, so it reads as atmosphere and stays safe for
 * people sensitive to flashing.
 */

export type GlitchKind = 'static' | 'glitch' | 'tear';
export type GlitchStrength = 1 | 2 | 3;
export type GlitchLevel = 'off' | 'subtle' | 'intense';

export interface GlitchRequest {
  kind: GlitchKind;
  strength: GlitchStrength;
  /** Also play the matching sound (ambient glitches; event glitches have their own cue). */
  withSound: boolean;
}

export const fxBus = new EventTarget();

export function trigger(kind: GlitchKind, strength: GlitchStrength = 1, withSound = false) {
  fxBus.dispatchEvent(new CustomEvent<GlitchRequest>('glitch', { detail: { kind, strength, withSound } }));
}

/** How long each glitch shows, in ms. */
export function durationOf(kind: GlitchKind, strength: GlitchStrength): number {
  const table: Record<GlitchKind, Record<GlitchStrength, number>> = {
    static: { 1: 320, 2: 520, 3: 850 },
    tear: { 1: 160, 2: 220, 3: 300 },
    glitch: { 1: 180, 2: 260, 3: 380 },
  };
  return table[kind][strength];
}

/** Seconds between ambient glitches: [min, max]. */
export const AMBIENT_GAP: Record<Exclude<GlitchLevel, 'off'>, [number, number]> = {
  subtle: [35, 90],
  intense: [10, 30],
};

/** Picks an ambient glitch. Mostly light static, sometimes a tear or a glitch. */
export function ambientPick(level: Exclude<GlitchLevel, 'off'>, rnd = Math.random): { kind: GlitchKind; strength: GlitchStrength } {
  const r = rnd();
  const kind: GlitchKind = r < 0.55 ? 'static' : r < 0.8 ? 'tear' : 'glitch';
  const strength: GlitchStrength = level === 'intense' && rnd() < 0.4 ? 2 : 1;
  return { kind, strength };
}

/** The strongest glitch a batch of new log events deserves, if any. */
export function glitchFor(events: string[]): { kind: GlitchKind; strength: GlitchStrength } | null {
  if (events.some((e) => e === 'cpZero' || e.startsWith('diveCrash'))) return { kind: 'static', strength: 3 };
  if (events.some((e) => e === 'threatHit' || e === 'cm-damage' || e === 'shockgrid' || e === 'feedback' || e === 'puzzle-backlash' || e === 'glyph')) return { kind: 'glitch', strength: 3 };
  if (events.some((e) => e === 'network-alert')) return { kind: 'static', strength: 2 };
  if (events.some((e) => e === 'purgeExecuted' || e === 'traceLocated' || e === 'traceLockout' || e === 'lockout')) return { kind: 'static', strength: 2 };
  if (events.some((e) => (e.startsWith('alarm') && e !== 'alarmSilent') || e === 'traceStart' || e === 'threatHostile' || e === 'purgeWarning'))
    return { kind: 'glitch', strength: 2 };
  if (events.some((e) => e === 'complication' || e === 'rival-won')) return { kind: 'glitch', strength: 1 };
  if (events.some((e) => e === 'hack-failure' || e === 'passwordBad' || e === 'puzzle-wrong')) return { kind: 'tear', strength: 1 };
  return null;
}
