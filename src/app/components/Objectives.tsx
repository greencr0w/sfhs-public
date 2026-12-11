import { useEffect, useRef, useState } from 'react';
import type { CheckInput, Ruleset, View } from '../../engine';
import { CheckForm } from './HackPanel';
import { FileText } from './FileText';

const REWARD_TITLE: Record<string, string> = { loot: 'Loot', lore: 'Lore', intel: 'Intel', note: 'Note' };

/** Loot, lore and intel revealed by one goal. */
function Rewards({ rewards, dim }: { rewards: NonNullable<View['objectives'][number]['rewards']>; dim: boolean }) {
  return (
    <div className={`rewards ${dim ? 'is-gm' : 'is-open'}`}>
      {rewards.map((r, i) => (
        <div key={i} className={`reward reward--${r.kind}`}>
          <p className="reward__title">
            <span className="reward__kind">{REWARD_TITLE[r.kind] ?? r.kind}</span>
            {r.title ? ` ${r.title}` : ''}
          </p>
          {r.text && <FileText text={r.text} />}
        </div>
      ))}
    </div>
  );
}

/** The run's goals as a checklist, with the payload once the run is complete. */
export function ObjectivesPanel({
  view,
  gm,
  onTick,
  onComplete,
}: {
  view: View;
  gm: boolean;
  onTick(id: string, done: boolean): void;
  onComplete(complete: boolean): void;
}) {
  const done = view.objectives.filter((o) => o.done).length;
  return (
    <section className={`panel objectives ${view.complete ? 'objectives--complete' : ''}`} aria-label="Objectives">
      <h3 className="objectives__title">
        Objectives{' '}
        <span className="objectives__count">
          {view.complete ? 'COMPLETE' : view.objectiveMode === 'any' ? 'any one' : `${done}/${view.objectives.length}`}
        </span>
      </h3>
      <ul className="objectives__list">
        {view.objectives.map((o) => (
          <li key={o.id} className={o.done ? 'is-done' : ''}>
            {gm ? (
              <label className="check" title={o.manual ? 'You tick this one when it happens' : 'Ticks itself when it happens; you can tick it by hand'}>
                <input type="checkbox" checked={o.done} onChange={(e) => onTick(o.id, e.target.checked)} />
                {o.label}
                {o.hidden && <span className="hint"> (hidden from players)</span>}
              </label>
            ) : (
              <>
                <span className="objectives__box" aria-hidden>
                  {o.done ? '[x]' : '[ ]'}
                </span>{' '}
                {o.label}
              </>
            )}
            {o.rewards && <Rewards rewards={o.rewards} dim={!o.done} />}
          </li>
        ))}
      </ul>
      {view.awaitingJackOut && <p className="objectives__exfil">Goal reached. Every hacker must jack out (Disconnect) to finish the run.</p>}
      {view.payload &&
        (view.complete ? (
          <div className="payload is-open">
            <p className="payload__title">Payload</p>
            <FileText text={view.payload} />
          </div>
        ) : (
          <details className="payload is-gm">
            <summary className="payload__title">Payload (players see it when the run is complete)</summary>
            <FileText text={view.payload} />
          </details>
        ))}
      {gm && (
        <div className="btn-row">
          {view.complete ? (
            <button className="btn" onClick={() => onComplete(false)} title="Take the completion back and keep playing">
              Reopen the run
            </button>
          ) : (
            <button className="btn" onClick={() => onComplete(true)} title="Declare the run a success now">
              Mark run complete
            </button>
          )}
        </div>
      )}
    </section>
  );
}

/**
 * Full-width OBJECTIVE COMPLETE banner for a few seconds when the run is won.
 * Only on the change, so reloading a finished run doesn't replay it.
 */
export function VictoryBanner({ view }: { view: View }) {
  const [show, setShow] = useState(false);
  const prev = useRef(view.complete?.at ?? null);
  useEffect(() => {
    const at = view.complete?.at ?? null;
    if (at && at !== prev.current) {
      setShow(true);
      const t = setTimeout(() => setShow(false), 4000);
      prev.current = at;
      return () => clearTimeout(t);
    }
    prev.current = at;
    if (!at) setShow(false);
  }, [view.complete?.at]);
  if (!show) return null;
  return (
    <div className="victory" role="alert" onClick={() => setShow(false)}>
      <div className="victory__box">
        <p className="victory__kicker">{view.encounterName}</p>
        <p className="victory__title">OBJECTIVE COMPLETE</p>
        <p className="victory__sub">{view.payload ? 'Payload unlocked. See Objectives.' : 'The run is a success.'}</p>
      </div>
    </div>
  );
}

function sweepClock(w: NonNullable<View['sweep']>, now: number): string {
  if (w.unit === 'rounds') return `${w.remaining} round${w.remaining === 1 ? '' : 's'}`;
  const secs = w.endsAt !== null && !w.paused ? Math.max(0, Math.ceil((w.endsAt - now) / 1000)) : w.remaining;
  return `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
}

/** Heat meter, sysadmin sweep and network alert, in the alerts strip. */
export function PressureAlerts({
  view,
  gm,
  now,
  ruleset,
  canDistract,
  jackOutAs,
  act,
}: {
  view: View;
  gm: boolean;
  now: number;
  ruleset: Ruleset;
  canDistract: boolean;
  /** The hacker this screen acts as, if they are still connected. */
  jackOutAs?: string;
  act: {
    jackOut(): void;
    distract(c: CheckInput, by?: string): void;
    heat(n: number): void;
    alert(on: boolean): void;
    pauseSweep(paused: boolean): void;
  };
}) {
  const [by, setBy] = useState('');
  const { heat, sweep, alert } = view;
  const out: React.ReactNode[] = [];
  if (alert)
    out.push(
      <div key="alert" className="alert alert--danger" role="alert">
        <strong>NETWORK ALERT</strong>
        {alert.cause === 'heat' ? 'Too much noise in the logs.' : alert.cause === 'sweep' ? "The sysadmin's sweep found the intrusion." : 'The intrusion has been noticed.'}
        {gm && (
          <button className="btn" onClick={() => act.alert(false)} title="Clear the alert and set heat back to zero">
            Stand down
          </button>
        )}
      </div>,
    );
  if (heat && !view.complete) {
    const pct = Math.min(100, Math.round((heat.value / heat.limit) * 100));
    const tone = alert ? 'danger' : pct >= 75 ? 'warn' : 'ok';
    out.push(
      <div key="heat" className={`alert alert--${tone === 'danger' ? 'danger' : 'warn'} heat heat--${tone}`} role="status">
        <strong>HEAT</strong>
        <span className="meter" role="meter" aria-valuemin={0} aria-valuemax={heat.limit} aria-valuenow={heat.value} aria-label="Heat">
          <span className="meter__fill" style={{ width: `${pct}%` }} />
        </span>
        <span className="heat__num">
          {heat.value}/{heat.limit}
        </span>
        {!alert && <span className="hint">Failed checks raise it. At the limit, alarms and traces go live.</span>}
        {gm && (
          <>
            <button className="btn" onClick={() => act.heat(Math.max(0, heat.value - 1))} aria-label="Lower heat">
              −
            </button>
            <button className="btn" onClick={() => act.heat(heat.value + 1)} aria-label="Raise heat">
              +
            </button>
            {!alert && (
              <button className="btn" onClick={() => act.alert(true)}>
                Raise alert
              </button>
            )}
          </>
        )}
      </div>,
    );
  }
  if (sweep && !view.complete)
    out.push(
      <div key="sweep" className={`alert ${sweep.unit === 'rounds' && sweep.remaining <= 2 ? 'alert--danger' : 'alert--warn'}`} role="status">
        <strong>SYSADMIN SWEEP</strong> in <span className="clock">{sweepClock(sweep, now)}</span>
        {sweep.paused && <span>(paused)</span>}
        {canDistract && (
          <details>
            <summary>Distract the sysadmin</summary>
            <p className="hint">
              Anyone in the party can try: a fake support call, a delivery at the front desk. Success buys 2 rounds and makes the next try 1 harder;
              failing by 5 or more hurries them.
            </p>
            {gm && (
              <label className="field field--inline">
                Who
                <input value={by} onChange={(e) => setBy(e.target.value)} placeholder="Character name" maxLength={40} />
              </label>
            )}
            <CheckForm
              ruleset={ruleset}
              title="Distract"
              check="Charisma (Deception or Persuasion)"
              dc={view.showDcs ? sweep.dc : undefined}
              onSubmit={(c) => act.distract(c, gm ? by : undefined)}
            />
          </details>
        )}
        {gm && (
          <button className="btn" onClick={() => act.pauseSweep(!sweep.paused)}>
            {sweep.paused ? 'Resume' : 'Pause'}
          </button>
        )}
      </div>,
    );
  if (view.complete)
    out.unshift(
      <div key="complete" className="alert alert--good" role="status">
        <strong>OBJECTIVE COMPLETE</strong> The run is a success{view.payload ? ': the payload is in the Objectives panel.' : '.'}
      </div>,
    );
  else if (view.awaitingJackOut)
    out.unshift(
      <div key="exfil" className="alert alert--good" role="status">
        <strong>GOAL REACHED</strong> Now jack out: every hacker must disconnect to finish the run.
        {jackOutAs && (
          <button className="btn" onClick={act.jackOut}>
            Jack out ({jackOutAs})
          </button>
        )}
      </div>,
    );
  return out.length ? <>{out}</> : null;
}
