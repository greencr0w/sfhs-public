import { useEffect, useRef, useState } from 'react';
import type { CheckInput, IntelUse, Ruleset, View, ViewNode } from '../../engine';
import { CheckForm } from './HackPanel';

/** Heist planning: scouting checks before the run, and intel to spend on what they found. */
export function PlanningPanel({
  view,
  gm,
  selected,
  canScout,
  ruleset,
  onScout,
  onSpend,
  onStart,
}: {
  view: View;
  gm: boolean;
  selected?: ViewNode;
  canScout?: boolean;
  ruleset: Ruleset;
  onScout(c: CheckInput, by?: string): void;
  onSpend(use: IntelUse, nodeId?: string): void;
  onStart(): void;
}) {
  const p = view.planning;
  const [by, setBy] = useState('');
  if (!p?.active) return null;
  const sel = selected && selected.type !== 'entry' && !selected.unlocked ? selected : undefined;
  const can = !!canScout && p.intel > 0;
  return (
    <section className="extras-panel extras-panel--planning" aria-label="Planning">
      <h3>
        Planning <span className="intel-count">{p.intel} intel</span>
      </h3>
      <p className="hint">
        Before the run: scout the target to gather intel ({p.rollsLeft} check{p.rollsLeft === 1 ? '' : 's'} left, DC {p.dc}). A success gives 1 intel (2 if it beats the DC by 10). Failing by 5
        or more gets someone noticed{view.heat ? ' (+1 heat)' : ''}.
      </p>
      {canScout && p.rollsLeft > 0 && (
        <CheckForm ruleset={ruleset} title="Scout the target" check="Any fitting skill (Investigation, Computers, Stealth, Deception)" dc={p.dc} onSubmit={(c) => onScout(c, gm ? by : undefined)}>
          {gm && (
            <label className="field">
              Who is scouting <input value={by} placeholder="Name" onChange={(e) => setBy(e.target.value)} />
            </label>
          )}
        </CheckForm>
      )}
      <div className="btn-row">
        <button className="btn btn--small" disabled={!can || !p.canReveal} onClick={() => onSpend('reveal')} title="Map the next node out from what you know">
          Map a node
        </button>
        <button className="btn btn--small" disabled={!can || !sel} onClick={() => sel && onSpend('prep', sel.id)} title="DC −2 on the selected node (at most −4)">
          Prep exploit{sel ? `: ${sel.name}` : ''}
        </button>
        <button className="btn btn--small" disabled={!can || !sel?.puzzle || sel.puzzle.hints >= sel.puzzle.maxHints} onClick={() => sel && onSpend('hint', sel.id)} title="One more hint on the selected node's puzzle">
          Puzzle hint
        </button>
        <button className="btn btn--small" disabled={!can || !sel || !!sel.edge?.advantage} onClick={() => sel && onSpend('edge', sel.id)} title="Advantage on the first check against the selected node">
          Insider tip
        </button>
      </div>
      {!sel && p.intel > 0 && <p className="hint">Select a locked node on the map to spend intel on it.</p>}
      {gm && (
        <button className="btn btn--primary" onClick={onStart}>
          Start the run
        </button>
      )}
      {!gm && <p className="hint">The GM starts the run when the crew is ready.</p>}
    </section>
  );
}

/** The complications deck: the latest twist, the ones before, and (GM) a draw button. */
export function DeckPanel({ view, gm, onDraw }: { view: View; gm: boolean; onDraw(): void }) {
  const d = view.deck;
  const last = d?.drawn.at(-1);
  const seen = useRef(d?.drawn.length ?? 0);
  const [fresh, setFresh] = useState(false);
  useEffect(() => {
    const n = d?.drawn.length ?? 0;
    if (n > seen.current) {
      setFresh(true);
      const t = setTimeout(() => setFresh(false), 600);
      seen.current = n;
      return () => clearTimeout(t);
    }
    seen.current = n;
  }, [d?.drawn.length]);
  if (!d || (!gm && !last)) return null;
  const [title, ...rest] = (last?.text ?? '').split(': ');
  return (
    <section className="extras-panel extras-panel--deck" aria-label="Complications">
      <h3>
        Complications <span className="hint">{d.every ? `every ${d.every} round${d.every === 1 ? '' : 's'}` : 'GM draws'}</span>
      </h3>
      {last ? (
        <div className={`card-drawn ${fresh ? 'card-drawn--new' : ''}`}>
          <p className="card-drawn__title">
            {title} <span className="hint">round {last.round}</span>
          </p>
          <p>{rest.join(': ')}</p>
        </div>
      ) : (
        <p className="hint">No complications yet.</p>
      )}
      {d.drawn.length > 1 && (
        <ol className="card-history" reversed>
          {d.drawn
            .slice(0, -1)
            .reverse()
            .map((c, i) => (
              <li key={i}>
                {c.text.split(':')[0]} <span className="hint">(round {c.round})</span>
              </li>
            ))}
        </ol>
      )}
      {gm && (
        <button className="btn btn--small" disabled={!!view.planning?.active} onClick={onDraw}>
          Draw a complication ({d.left} left)
        </button>
      )}
    </section>
  );
}

/** The rival hacker: how close they are, and a counter-hack to slow them down. */
export function RivalPanel({
  view,
  ruleset,
  canAct,
  onCounter,
  onSelect,
}: {
  view: View;
  ruleset: Ruleset;
  canAct: boolean;
  onCounter(c: CheckInput): void;
  onSelect(id: string): void;
}) {
  const r = view.rival;
  if (!r) return null;
  const at = r.at ? view.nodes.find((n) => n.id === r.at) : undefined;
  return (
    <section className={`extras-panel extras-panel--rival ${r.won ? 'rival--won' : ''}`} aria-label="Rival hacker">
      <h3>
        Rival: {r.name} <span className="hint">{r.won ? 'got there first' : `${r.stepsLeft} node${r.stepsLeft === 1 ? '' : 's'} to go`}</span>
      </h3>
      {r.steps > 0 && (
        <div className="rival-track" aria-hidden>
          {Array.from({ length: r.steps }, (_, i) => (
            <span key={i} className={i < r.steps - r.stepsLeft ? 'is-done' : ''} />
          ))}
        </div>
      )}
      <p className="hint">
        {r.won
          ? `${r.name} reached ${r.targetName ?? 'their target'} before you. The GM decides what they took.`
          : `Racing you to ${r.targetName ?? 'something deep in the network'}.`}
        {at && !r.won ? (
          <>
            {' '}
            Now in{' '}
            <button className="linklike" onClick={() => onSelect(at.id)}>
              {at.name}
            </button>
            .
          </>
        ) : null}
        {r.stalled > 0 && !r.won ? ` Rebooting: ${r.stalled} round${r.stalled === 1 ? '' : 's'}.` : ''}
      </p>
      {canAct && !r.won && !view.planning?.active && (
        <details>
          <summary className="hint">Counter-hack {r.name}</summary>
          <p className="hint">Success knocks them back a node and costs them a round. Each success makes the next one 1 harder. Failing by 5 or more lets them trace you{view.heat ? ' (+1 heat)' : ''}.</p>
          <CheckForm ruleset={ruleset} title={`Counter-hack ${r.name}`} check={ruleset.defaultCheck} dc={view.showDcs ? r.dc : undefined} onSubmit={onCounter} />
        </details>
      )}
    </section>
  );
}
