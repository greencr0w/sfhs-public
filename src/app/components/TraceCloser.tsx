import { useRef } from 'react';
import type { ViewCountdown } from '../../engine';

/**
 * Trace flourish: a red targeting frame closes in from the screen edges as the
 * trace runs down. Purely for show, under everything you click; with Reduce
 * motion on it stops pulsing but still closes.
 */
export function TraceCloser({ clock, now }: { clock: ViewCountdown; now: number }) {
  const left = clock.unit === 'rounds' || clock.endsAt === null ? clock.remaining : Math.max(0, (clock.endsAt - now) / 1000);
  // The most time seen so far stands in for the whole trace (bouncing it adds time).
  const most = useRef(left);
  if (left > most.current) most.current = left;
  const gone = Math.min(1, Math.max(0, most.current > 0 ? 1 - left / most.current : 1));
  return (
    <div
      className={`trace-closer ${gone >= 0.75 ? 'is-high' : ''} ${clock.paused ? 'is-paused' : ''}`}
      style={{ '--p': gone.toFixed(3) } as React.CSSProperties}
      aria-hidden="true"
    />
  );
}
