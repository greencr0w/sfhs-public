/**
 * Terminal sound effects, made on the fly with Web Audio (no sound files).
 * Browsers only allow sound after the person has clicked something, which every
 * hack does, so the audio context is created lazily.
 */

export type Cue = 'success' | 'failure' | 'alarm' | 'tick' | 'hit' | 'root' | 'crash' | 'found';

let ctx: AudioContext | null = null;
let volume = 0.5;

export function setVolume(v: number) {
  volume = Math.max(0, Math.min(1, v));
}

function ac(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  ctx ??= new AC();
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

function tone(a: AudioContext, freq: number, start: number, dur: number, type: OscillatorType = 'square', gain = 0.15, slideTo?: number) {
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, a.currentTime + start);
  if (slideTo) o.frequency.linearRampToValueAtTime(slideTo, a.currentTime + start + dur);
  const peak = gain * volume;
  g.gain.setValueAtTime(0.0001, a.currentTime + start);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), a.currentTime + start + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + start + dur);
  o.connect(g).connect(a.destination);
  o.start(a.currentTime + start);
  o.stop(a.currentTime + start + dur + 0.02);
}

export function play(cue: Cue) {
  if (volume <= 0) return;
  const a = ac();
  if (!a) return;
  switch (cue) {
    case 'success':
      tone(a, 660, 0, 0.08);
      tone(a, 990, 0.09, 0.12);
      break;
    case 'found':
      tone(a, 880, 0, 0.05, 'triangle', 0.1);
      break;
    case 'failure':
      tone(a, 180, 0, 0.25, 'sawtooth', 0.12, 120);
      break;
    case 'alarm':
      for (let i = 0; i < 3; i++) tone(a, 600, i * 0.32, 0.3, 'square', 0.1, 900);
      break;
    case 'tick':
      tone(a, 1200, 0, 0.04, 'square', 0.08);
      break;
    case 'hit':
      tone(a, 120, 0, 0.18, 'sawtooth', 0.18, 60);
      break;
    case 'root':
      [523, 659, 784, 1047].forEach((f, i) => tone(a, f, i * 0.09, 0.12, 'square', 0.12));
      break;
    case 'crash':
      tone(a, 400, 0, 0.7, 'sawtooth', 0.15, 40);
      break;
  }
}

const PRIORITY: Cue[] = ['crash', 'alarm', 'root', 'hit', 'failure', 'success', 'tick', 'found'];

/** Plays the most important sound among new log events. */
export function playFor(events: string[]) {
  const cues = events.map(cueFor).filter((c): c is Cue => !!c);
  const best = PRIORITY.find((c) => cues.includes(c));
  if (best) play(best);
}

/** Which sound a log event makes, if any. */
export function cueFor(event: string): Cue | null {
  if (event === 'hack-success' || event === 'passwordOk' || event === 'rootOpen' || event === 'decoySpotted' || event === 'threatDeleted') return 'success';
  if (event === 'hack-failure' || event === 'passwordBad' || event === 'failure-threshold') return 'failure';
  if (event === 'rootAccess' || event === 'rootOverkill' || event === 'memberRank') return 'root';
  if (event === 'alarmSilent') return 'tick';
  if (event.startsWith('alarm') || ['traceStart', 'lockout', 'shockgrid', 'feedback', 'purgeWarning', 'threatHostile', 'purgeExecuted', 'traceLocated', 'traceLockout'].includes(event))
    return 'alarm';
  if (event === 'traceTick' || event === 'traceSlip' || event === 'newRound') return 'tick';
  if (event === 'threatHit') return 'hit';
  if (event === 'cpZero' || event.startsWith('diveCrash')) return 'crash';
  if (event === 'discovered' || event === 'node-discovered') return 'found';
  return null;
}
