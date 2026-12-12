import { COMPLICATIONS } from '../../engine';
import type { Encounter } from '../../engine';

/**
 * Optional table extras for a network: the timing bar, heist planning, the
 * complications deck and (Genesis Terminal only) a rival hacker. All off
 * unless the GM turns them on.
 */
export function ExtrasSettings({ encounter, onChange }: { encounter: Encounter; onChange(patch: Partial<Encounter>): void }) {
  const int = (v: string, lo: number, hi: number, dflt: number) => {
    const n = Math.floor(Number(v));
    return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : dflt;
  };
  const on = !!(encounter.timingBar || encounter.planning || encounter.complications || encounter.rival);
  const deck = encounter.complications;
  const chosen = new Set(deck?.cards?.length ? deck.cards : COMPLICATIONS.map((c) => c.id));
  const targets = encounter.nodes.filter((n) => n.type !== 'entry' && n.type !== 'threat');
  return (
    <details className="panel" open={on}>
      <summary>Table extras: timing bar, planning, complications, rival</summary>
      <p className="hint">All optional. Minigames give an edge (advantage or a bonus); the roll still decides.</p>
      <label className="check">
        <input type="checkbox" checked={!!encounter.timingBar} onChange={(e) => onChange({ timingBar: e.target.checked || undefined })} /> Timing bar on hack checks
      </label>
      <p className="hint">Before a hack check, the hacker may stop a sweeping marker in a window. Inside: advantage. Harder DCs make the window smaller.</p>

      <label className="check">
        <input type="checkbox" checked={!!encounter.planning} onChange={(e) => onChange({ planning: e.target.checked ? { rolls: 3, dc: 12 } : undefined })} /> Heist planning before the run
      </label>
      {encounter.planning && (
        <div className="inline-form">
          <label className="field field--inline">
            Scouting checks
            <input type="number" min={1} max={10} value={encounter.planning.rolls} onChange={(e) => onChange({ planning: { ...encounter.planning!, rolls: int(e.target.value, 1, 10, 3) } })} />
          </label>
          <label className="field field--inline">
            DC
            <input type="number" min={1} max={40} value={encounter.planning.dc} onChange={(e) => onChange({ planning: { ...encounter.planning!, dc: int(e.target.value, 1, 40, 12) } })} />
          </label>
        </div>
      )}
      <p className="hint">The crew scouts the target before the run. Each success is intel to spend: map a node, prep an exploit (DC −2), learn a puzzle hint, or an insider tip (advantage on the first check). The sweep clock waits until you start the run.</p>

      <label className="check">
        <input type="checkbox" checked={!!deck} onChange={(e) => onChange({ complications: e.target.checked ? { every: 2 } : undefined })} /> Complications deck
      </label>
      {deck && (
        <>
          <label className="field field--inline">
            Draw every (rounds, 0 = only when you draw)
            <input type="number" min={0} max={20} value={deck.every} onChange={(e) => onChange({ complications: { ...deck, every: int(e.target.value, 0, 20, 2) } })} />
          </label>
          <div className="mods">
            {COMPLICATIONS.filter((c) => !c.needsRival || encounter.rival).map((c) => (
              <label key={c.id} className="check" title={c.text}>
                <input
                  type="checkbox"
                  checked={chosen.has(c.id)}
                  onChange={(e) => {
                    const next = new Set(chosen);
                    if (e.target.checked) next.add(c.id);
                    else next.delete(c.id);
                    const cards = COMPLICATIONS.map((x) => x.id).filter((id) => next.has(id));
                    onChange({ complications: { ...deck, cards: cards.length === COMPLICATIONS.length ? undefined : cards.length ? cards : [c.id] } });
                  }}
                />
                {c.title}
              </label>
            ))}
          </div>
        </>
      )}
      <p className="hint">A random twist each draw: a shift change, a power flicker, a hot patch, a lucky break... Everyone sees the card.</p>

      <label className="check">
        <input type="checkbox" checked={!!encounter.rival} onChange={(e) => onChange({ rival: e.target.checked ? { name: 'Nyx', bonus: 5 } : undefined })} /> Rival hacker
      </label>
      {encounter.rival && (
        <div className="inline-form">
          <label className="field field--inline">
            Name
            <input value={encounter.rival.name} maxLength={40} onChange={(e) => onChange({ rival: { ...encounter.rival!, name: e.target.value } })} />
          </label>
          <label className="field field--inline">
            Check bonus
            <input type="number" min={-5} max={20} value={encounter.rival.bonus} onChange={(e) => onChange({ rival: { ...encounter.rival!, bonus: int(e.target.value, -5, 20, 5) } })} />
          </label>
          <label className="field field--inline">
            Starts after (rounds)
            <input type="number" min={0} max={20} value={encounter.rival.delay ?? 0} onChange={(e) => onChange({ rival: { ...encounter.rival!, delay: int(e.target.value, 0, 20, 0) } })} />
          </label>
          <label className="field field--inline">
            Racing to
            <select value={encounter.rival.targetId ?? ''} onChange={(e) => onChange({ rival: { ...encounter.rival!, targetId: e.target.value || undefined } })}>
              <option value="">The first goal (or root)</option>
              {targets.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
      <p className="hint">An NPC hacker racing the crew to a node. Each round they try the next node on the way (free through nodes the crew opened). A counter-hack (DC 10 + their bonus) knocks them back a node and costs them a round.</p>
    </details>
  );
}
