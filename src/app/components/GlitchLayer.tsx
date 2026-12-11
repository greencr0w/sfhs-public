import { useEffect, useRef, useState } from 'react';
import { AMBIENT_GAP, ambientPick, durationOf, fxBus } from '../fx';
import type { GlitchKind, GlitchLevel, GlitchRequest, GlitchStrength } from '../fx';
import { play } from '../sound';

interface Active {
  key: number;
  kind: GlitchKind;
  strength: GlitchStrength;
  bars: { top: number; height: number; shift: number }[];
}

/**
 * Draws screen glitches over the whole app and, when level is not off, sets off
 * ambient ones now and then. Ambient glitches pause while the tab is hidden and
 * while `ambient` is false (the editor, where they would get in the way).
 */
export function GlitchLayer({ level, ambient, sound }: { level: GlitchLevel; ambient: boolean; sound: boolean }) {
  const [active, setActive] = useState<Active | null>(null);
  const soundRef = useRef(sound);
  soundRef.current = sound;
  const seq = useRef(0);

  // Show a glitch when asked.
  useEffect(() => {
    if (level === 'off') return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onGlitch = (e: Event) => {
      const { kind, strength, withSound } = (e as CustomEvent<GlitchRequest>).detail;
      if (withSound && soundRef.current) play(kind === 'static' ? (strength >= 2 ? 'staticHeavy' : 'static') : 'glitch');
      const n = kind === 'static' ? 1 + strength : 2 + strength * 2;
      const bars = Array.from({ length: n }, () => ({
        top: Math.random() * 96,
        height: kind === 'static' ? 3 + Math.random() * 10 : 0.4 + Math.random() * (1.5 * strength),
        shift: (Math.random() - 0.5) * 6 * strength,
      }));
      setActive({ key: ++seq.current, kind, strength, bars });
      clearTimeout(timer);
      timer = setTimeout(() => setActive(null), durationOf(kind, strength));
    };
    fxBus.addEventListener('glitch', onGlitch);
    return () => {
      fxBus.removeEventListener('glitch', onGlitch);
      clearTimeout(timer);
      setActive(null);
    };
  }, [level]);

  // Ambient glitches.
  useEffect(() => {
    if (level === 'off' || !ambient) return;
    const [min, max] = AMBIENT_GAP[level];
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      timer = setTimeout(
        () => {
          if (!document.hidden) {
            const { kind, strength } = ambientPick(level);
            fxBus.dispatchEvent(new CustomEvent<GlitchRequest>('glitch', { detail: { kind, strength, withSound: true } }));
          }
          schedule();
        },
        (min + Math.random() * (max - min)) * 1000,
      );
    };
    schedule();
    return () => clearTimeout(timer);
  }, [level, ambient]);

  // The content shake and colour split go on <body> so they reach everything.
  useEffect(() => {
    const cls = active && active.kind === 'glitch' ? `fx-glitch fx-glitch--${active.strength}` : '';
    if (cls) document.body.classList.add(...cls.split(' '));
    return () => {
      if (cls) document.body.classList.remove(...cls.split(' '));
    };
  }, [active]);

  if (!active) return null;
  return (
    <div key={active.key} className={`fx fx--${active.kind} fx--s${active.strength}`} aria-hidden="true">
      {active.kind === 'static' && <NoiseCanvas strength={active.strength} />}
      {active.bars.map((b, i) => (
        <span key={i} className="fx__bar" style={{ top: `${b.top}%`, height: `${b.height}%`, ['--shift' as string]: `${b.shift}%` }} />
      ))}
    </div>
  );
}

/** Chunky TV snow, redrawn about 25 times a second for as long as it shows. */
function NoiseCanvas({ strength }: { strength: GlitchStrength }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    const g = c?.getContext('2d');
    if (!c || !g) return;
    const img = g.createImageData(c.width, c.height);
    const px = new Uint32Array(img.data.buffer);
    let raf = 0;
    let last = 0;
    const draw = (t: number) => {
      if (t - last > 40) {
        last = t;
        for (let i = 0; i < px.length; i++) {
          const v = (Math.random() * 255) | 0;
          // Green-tinted snow (ABGR on little-endian machines).
          px[i] = (255 << 24) | ((v >> 1) << 16) | (v << 8) | (v >> 2);
        }
        g.putImageData(img, 0, 0);
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [strength]);
  return <canvas ref={ref} className="fx__snow" width={200} height={120} />;
}
