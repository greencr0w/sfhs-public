/**
 * Terminal sound effects, made on the fly with Web Audio (no sound files, so
 * nothing to license). Browsers only allow sound after the person has clicked
 * or pressed a key, so the audio context is only created after that; sounds
 * asked for before then (such as ambient static) are skipped silently.
 */

export type Cue =
  | 'success'
  | 'failure'
  | 'alarm'
  | 'tick'
  | 'hit'
  | 'root'
  | 'crash'
  | 'found'
  | 'denied'
  | 'zap'
  | 'ping'
  | 'klaxon'
  | 'boot'
  | 'connect'
  | 'keys'
  | 'click'
  | 'static'
  | 'staticHeavy'
  | 'glitch'
  | 'victory';

export const CUES: Cue[] = [
  'success',
  'failure',
  'alarm',
  'tick',
  'hit',
  'root',
  'crash',
  'found',
  'denied',
  'zap',
  'ping',
  'klaxon',
  'boot',
  'connect',
  'keys',
  'click',
  'static',
  'staticHeavy',
  'glitch',
  'victory',
];

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let noise: AudioBuffer | null = null;
let volume = 0.5;
let unlocked = false;

/** Master volume, 0 to 1. Applies to sounds already playing too. */
export function setVolume(v: number) {
  volume = Math.max(0, Math.min(1, v));
  if (ctx && master) master.gain.setTargetAtTime(volume, ctx.currentTime, 0.02);
}

export function getVolume() {
  return volume;
}

/** Marks that the person has interacted with the page, so audio may start. */
function unlock() {
  unlocked = true;
  window.removeEventListener('pointerdown', unlock, true);
  window.removeEventListener('keydown', unlock, true);
}
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', unlock, true);
  window.addEventListener('keydown', unlock, true);
}

function ac(): AudioContext | null {
  if (typeof window === 'undefined' || !unlocked) return null;
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  if (!ctx) {
    ctx = new AC();
    // A gentle limiter so stacked cues never clip.
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -12;
    comp.ratio.value = 6;
    master = ctx.createGain();
    master.gain.value = volume;
    master.connect(comp).connect(ctx.destination);
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

function noiseBuffer(a: AudioContext): AudioBuffer {
  if (noise) return noise;
  const len = a.sampleRate * 2;
  noise = a.createBuffer(1, len, a.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return noise;
}

function env(a: AudioContext, start: number, dur: number, peak: number, attack = 0.01): GainNode {
  const g = a.createGain();
  const t = a.currentTime + start;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  return g;
}

function tone(a: AudioContext, freq: number, start: number, dur: number, type: OscillatorType = 'square', gain = 0.15, slideTo?: number) {
  const o = a.createOscillator();
  const t = a.currentTime + start;
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.linearRampToValueAtTime(slideTo, t + dur);
  o.connect(env(a, start, dur, gain)).connect(master!);
  o.start(t);
  o.stop(t + dur + 0.02);
}

/** A burst of filtered white noise: radio static, hiss and crackle. */
function hiss(a: AudioContext, start: number, dur: number, gain: number, filter: BiquadFilterType = 'bandpass', freq = 3000, q = 0.7, attack = 0.005) {
  const src = a.createBufferSource();
  src.buffer = noiseBuffer(a);
  const f = a.createBiquadFilter();
  f.type = filter;
  f.frequency.value = freq;
  f.Q.value = q;
  const t = a.currentTime + start;
  src.connect(f).connect(env(a, start, dur, gain, attack)).connect(master!);
  src.start(t, Math.random() * 1.5);
  src.stop(t + dur + 0.02);
}

/** Static with random crackles riding on top, like a bad signal. */
function crackle(a: AudioContext, start: number, dur: number, gain: number) {
  hiss(a, start, dur, gain * 0.55, 'bandpass', 2400, 0.5, 0.02);
  const pops = Math.max(3, Math.round(dur * 30));
  for (let i = 0; i < pops; i++) {
    const at = start + Math.random() * dur;
    hiss(a, at, 0.012 + Math.random() * 0.025, gain * (0.5 + Math.random()), 'highpass', 1500 + Math.random() * 4000, 0.7, 0.002);
  }
}

export function play(cue: Cue) {
  if (volume <= 0) return;
  const a = ac();
  if (!a || !master) return;
  switch (cue) {
    case 'success':
      tone(a, 660, 0, 0.08);
      tone(a, 990, 0.09, 0.12);
      break;
    case 'found':
      tone(a, 880, 0, 0.05, 'triangle', 0.1);
      tone(a, 1320, 0.05, 0.06, 'triangle', 0.06);
      break;
    case 'failure':
      tone(a, 180, 0, 0.25, 'sawtooth', 0.12, 120);
      hiss(a, 0, 0.12, 0.05, 'lowpass', 900);
      break;
    case 'denied':
      // Two flat buzzes: ACCESS DENIED.
      tone(a, 140, 0, 0.14, 'square', 0.1);
      tone(a, 140, 0.18, 0.2, 'square', 0.1);
      tone(a, 147, 0.18, 0.2, 'sawtooth', 0.05);
      break;
    case 'alarm':
      for (let i = 0; i < 3; i++) tone(a, 600, i * 0.32, 0.3, 'square', 0.1, 900);
      break;
    case 'klaxon':
      for (let i = 0; i < 2; i++) {
        tone(a, 330, i * 0.6, 0.5, 'sawtooth', 0.09, 220);
        tone(a, 335, i * 0.6, 0.5, 'square', 0.05, 224);
      }
      break;
    case 'tick':
      tone(a, 1200, 0, 0.04, 'square', 0.08);
      break;
    case 'ping':
      // Sonar sweep for the trace closing in.
      tone(a, 1400, 0, 0.45, 'sine', 0.12, 1250);
      tone(a, 1400, 0.22, 0.35, 'sine', 0.03, 1250);
      break;
    case 'hit':
      tone(a, 120, 0, 0.18, 'sawtooth', 0.18, 60);
      crackle(a, 0, 0.18, 0.12);
      break;
    case 'zap':
      tone(a, 1800, 0, 0.22, 'sawtooth', 0.08, 90);
      hiss(a, 0.02, 0.15, 0.06, 'highpass', 3000);
      break;
    case 'root':
      [523, 659, 784, 1047].forEach((f, i) => tone(a, f, i * 0.09, 0.12, 'square', 0.12));
      tone(a, 1568, 0.38, 0.3, 'triangle', 0.06);
      break;
    case 'crash':
      tone(a, 400, 0, 0.7, 'sawtooth', 0.15, 40);
      crackle(a, 0.05, 0.9, 0.18);
      break;
    case 'boot':
      // Power-on: mains hum swelling up, then a ready chirp.
      tone(a, 60, 0, 0.6, 'sawtooth', 0.05, 62);
      tone(a, 120, 0, 0.6, 'sine', 0.05);
      hiss(a, 0, 0.5, 0.03, 'bandpass', 5000, 0.5, 0.25);
      tone(a, 1760, 0.55, 0.05, 'square', 0.06);
      tone(a, 2350, 0.62, 0.07, 'square', 0.05);
      break;
    case 'connect':
      // A short modem-style handshake.
      [1200, 2100, 1200, 2400, 1800].forEach((f, i) => tone(a, f, i * 0.06, 0.06, 'square', 0.04));
      hiss(a, 0.3, 0.25, 0.04, 'bandpass', 2000, 2);
      break;
    case 'keys':
      // A few soft keystrokes as a log line prints.
      for (let i = 0; i < 4; i++) hiss(a, i * 0.045 + Math.random() * 0.02, 0.02, 0.05, 'bandpass', 3500 + Math.random() * 1500, 4, 0.002);
      break;
    case 'click':
      hiss(a, 0, 0.018, 0.05, 'bandpass', 4200, 5, 0.001);
      break;
    case 'static':
      crackle(a, 0, 0.25 + Math.random() * 0.2, 0.08);
      break;
    case 'staticHeavy':
      crackle(a, 0, 0.6, 0.14);
      tone(a, 50, 0, 0.6, 'sawtooth', 0.04);
      break;
    case 'glitch':
      // Data corruption: fast random blips.
      for (let i = 0; i < 6; i++) tone(a, 200 + Math.random() * 2400, i * 0.025, 0.025, 'square', 0.05);
      break;
    case 'victory':
      // Run complete: a rising arpeggio that lands on a held chord, with a soft modem flourish.
      [392, 523, 659, 784].forEach((f, i) => tone(a, f, i * 0.11, 0.14, 'square', 0.1));
      [523, 659, 784, 1047].forEach((f) => tone(a, f, 0.5, 0.9, 'triangle', 0.07));
      [2100, 2400, 1800].forEach((f, i) => tone(a, f, 1.0 + i * 0.05, 0.05, 'square', 0.03));
      break;
  }
}

const PRIORITY: Cue[] = ['victory', 'crash', 'alarm', 'klaxon', 'root', 'hit', 'zap', 'denied', 'failure', 'success', 'boot', 'ping', 'tick', 'found', 'keys'];

/** Plays the most important sound among new log events; a plain log line gets soft keystrokes. */
export function playFor(events: string[], opts: { keys?: boolean } = {}) {
  const cues = events.map(cueFor).filter((c): c is Cue => !!c);
  const best = PRIORITY.find((c) => cues.includes(c)) ?? (events.length && opts.keys !== false ? 'keys' : undefined);
  if (best) play(best);
}

/** Which sound a log event makes, if any. */
export function cueFor(event: string): Cue | null {
  if (event === 'objective-complete') return 'victory';
  if (event === 'objective-done' || event === 'objective-exfil') return 'root';
  if (event === 'network-alert') return 'klaxon';
  if (event === 'heat-high' || event === 'sweep-near') return 'ping';
  if (event === 'distract-success') return 'success';
  if (event === 'distract-slip') return 'failure';
  if (event === 'passwordBad' || event === 'puzzle-wrong' || event === 'puzzle-edge-miss') return 'denied';
  if (event === 'puzzle-edge' || event.startsWith('intel-') || event === 'scout-success' || event === 'rival-knocked') return 'success';
  if (event === 'scout-noticed' || event === 'rival-counter-fail') return 'failure';
  if (event === 'complication') return 'glitch';
  if (event === 'rival-move') return 'ping';
  if (event === 'rival-won') return 'klaxon';
  if (event === 'run-start') return 'connect';
  if (event === 'puzzle-backlash') return 'zap';
  if (event === 'passwordBad' || event === 'puzzle-wrong') return 'denied';
  if (event === 'puzzle-backlash' || event === 'glyph') return 'zap';
  if (event === 'glyph-alarm') return 'alarm';
  if (event === 'dispel-failed' || event === 'ward-unravel-failed') return 'denied';
  if (event === 'ward-ended' || event === 'ward-suppressed' || event === 'ward-word' || event === 'veil-seen') return 'success';
  if (event === 'ward-found' || event === 'ward-identified') return 'found';
  if (event === 'puzzle-solved' || event === 'puzzle-check' || event === 'puzzle-hint') return 'success';
  if (event === 'threatDeleted') return 'zap';
  if (event === 'hack-success' || event === 'passwordOk' || event === 'rootOpen' || event === 'decoySpotted') return 'success';
  if (event === 'hack-failure' || event === 'failure-threshold') return 'failure';
  if (event === 'rootAccess' || event === 'rootOverkill' || event === 'memberRank') return 'root';
  if (event === 'session-start') return 'boot';
  if (event === 'alarmSilent') return 'tick';
  if (event === 'purgeWarning' || event === 'purgeExecuted') return 'klaxon';
  if (event.startsWith('alarm') || ['traceStart', 'lockout', 'shockgrid', 'feedback', 'threatHostile', 'traceLocated', 'traceLockout'].includes(event))
    return 'alarm';
  if (event === 'traceTick' || event === 'traceSlip') return 'ping';
  if (event === 'newRound') return 'tick';
  if (event === 'threatHit' || event === 'cm-damage') return 'hit';
  if (event === 'cpZero' || event.startsWith('diveCrash')) return 'crash';
  if (event === 'discovered' || event === 'node-discovered' || event === 'gm-reveal') return 'found';
  return null;
}
