import { createContext, useContext, useEffect, useState } from 'react';
import { rollDice } from '../../engine';
import type { Boost, CheckInput, Ruleset, RollMode, SituationModifier } from '../../engine';
import { TimingBar } from './TimingBar';

/** True when the GM uses secret rolls: players send their bonus and the server rolls. */
export const SecretRolls = createContext(false);

/** The acting hacker's stats, used to fill in the bonus for Computers checks. */
export const ActingHacker = createContext<{ intMod: number; proficiency: number } | null>(null);

const fmt = (n: number) => (n >= 0 ? `+${n}` : String(n));

/** Advantage and disadvantage cancel out, as in 5e. */
export function combineModes(modes: RollMode[]): RollMode {
  const adv = modes.includes('advantage');
  const dis = modes.includes('disadvantage');
  return adv && !dis ? 'advantage' : dis && !adv ? 'disadvantage' : 'normal';
}

/**
 * Make a check: the app rolls 1d20 or 2d20 plus a bonus, or the player types
 * their own total. Optional situation modifiers change the DC or the roll mode.
 */
export function CheckForm({
  ruleset,
  title,
  check,
  dc,
  onSubmit,
  actor,
  modifiers,
  feedback,
  submitLabel,
  children,
  boost,
  timing,
  preset,
}: {
  ruleset: Ruleset;
  title: string;
  /** Ability and skill text, such as "Intelligence (Computers)". */
  check: string;
  dc?: number;
  onSubmit(check: CheckInput): void;
  actor?: string;
  modifiers?: SituationModifier[];
  /** The acting hacker has Feedback (disadvantage on Computers checks). */
  feedback?: boolean;
  submitLabel?: string;
  children?: React.ReactNode;
  /** Edges waiting for this check (minigames, intel, complications). */
  boost?: Boost | null;
  /** Show the timing bar: stopping it in the sweet spot gives advantage. Harder DCs make the spot smaller. */
  timing?: { dc?: number } | null;
  /** Modifier ids ticked to start with ("Without Black Hat" on a ward hack). */
  preset?: string[];
}) {
  const [manual, setManual] = useState<RollMode>('normal');
  const [how, setHow] = useState<'roll' | 'total'>('roll');
  const who = useContext(ActingHacker);
  // Computers checks default to the hacker's Int modifier + proficiency, so beginners don't have to work it out.
  const computers = check === ruleset.defaultCheck;
  const rollModes = ruleset.rollModes !== false;
  const profLabel = (ruleset.proficiencyLabel ?? 'proficiency').toLowerCase();
  const suggested = who && computers ? who.intMod + who.proficiency : null;
  const [bonus, setBonus] = useState(String(suggested ?? 0));
  const [bonusEdited, setBonusEdited] = useState(false);
  useEffect(() => {
    if (!bonusEdited) setBonus(String(suggested ?? 0));
  }, [suggested, bonusEdited]);
  const [typed, setTyped] = useState('');
  const [ticked, setTicked] = useState<string[]>(() => [
    ...(feedback && modifiers?.some((m) => m.id === 'feedback') ? ['feedback'] : []),
    ...(preset ?? []).filter((id) => modifiers?.some((m) => m.id === id)),
  ]);
  const [lastResult, setLast] = useState<{ text: string; secret: boolean } | null>(null);
  const secret = useContext(SecretRolls);
  // Hide an old roll once the GM switches secret rolls on or off.
  const last = lastResult && lastResult.secret === secret ? lastResult.text : null;

  const [timed, setTimed] = useState<'hit' | 'miss' | null>(null);
  const activeMods = (modifiers ?? []).filter((m) => ticked.includes(m.id));
  // Secret rolls: the server adds the edges it knows about; the timing bar is the player's own.
  const edgeModes: RollMode[] = [
    ...(boost && !secret ? [boost.advantage ? 'advantage' : 'normal', boost.disadvantage ? 'disadvantage' : 'normal'] as RollMode[] : []),
    ...(timed === 'hit' ? ['advantage' as RollMode] : []),
  ];
  const edgeBonus = boost && !secret ? (boost.bonus ?? 0) : 0;
  const mode = rollModes ? combineModes([manual, ...activeMods.map((m) => m.mode ?? 'normal'), ...edgeModes]) : 'normal';
  const dcShift = activeMods.reduce((a, m) => a + m.dc, 0);

  const submit = () => {
    const mods = activeMods.map((m) => m.id);
    setTimed(null);
    if (secret) {
      const b = Number.parseInt(bonus, 10) || 0;
      setLast({ text: 'Sent. The result is in the log.', secret: true });
      onSubmit({ total: 0, bonus: b, mode, actor, modifiers: mods, request: true });
      return;
    }
    if (how === 'roll') {
      const b = (Number.parseInt(bonus, 10) || 0) + edgeBonus;
      const dice = rollDice(ruleset.diceForMode(mode), 20);
      const total = ruleset.totalFromDice(dice, b, mode);
      setLast({ text: `Rolled ${dice.join(' & ')}${mode !== 'normal' ? ` (${mode})` : ''} ${b >= 0 ? '+' : '-'} ${Math.abs(b)} = ${total}`, secret: false });
      onSubmit({ total, dice, bonus: b, mode, actor, modifiers: mods });
    } else {
      const total = Number.parseInt(typed, 10);
      if (!Number.isFinite(total)) return;
      setLast({ text: `Entered total ${total}`, secret: false });
      onSubmit({ total, mode, actor, modifiers: mods });
      setTyped('');
    }
  };

  return (
    <form
      className="hack-panel"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <h3>
        {title}
        {dc !== undefined && <span className="dc"> DC {dc + dcShift}</span>}
      </h3>
      <p className="hint">{check} check</p>
      {children}
      {boost && (
        <p className="edge-note">
          EDGE: {[boost.advantage && !boost.disadvantage ? 'advantage' : '', boost.disadvantage && !boost.advantage ? 'disadvantage' : '', boost.bonus ? fmt(boost.bonus) : ''].filter(Boolean).join(' and ') || 'cancels out'}{' '}
          <span className="hint">
            ({boost.from}){secret ? ' The server adds it to the roll.' : how === 'total' && boost.bonus ? ' Add the bonus to your total.' : ''}
          </span>
        </p>
      )}
      {timing && (
        <TimingBar dc={timing.dc} result={timed} onResult={setTimed} />
      )}
      {modifiers && modifiers.length > 0 && (
        <details>
          <summary className="hint">Situation ({activeMods.length} ticked)</summary>
          <div className="mods">
            {modifiers.map((m) => (
              <label key={m.id} className="check">
                <input
                  type="checkbox"
                  checked={ticked.includes(m.id)}
                  onChange={(e) => setTicked((t) => (e.target.checked ? [...t, m.id] : t.filter((x) => x !== m.id)))}
                />
                {m.label}{' '}
                <span className="hint">
                  ({[m.dc ? `DC ${m.dc > 0 ? '+' : ''}${m.dc}` : '', m.mode ?? ''].filter(Boolean).join(', ')})
                </span>
              </label>
            ))}
          </div>
        </details>
      )}
      {rollModes && <fieldset className="seg" aria-label="Roll mode">
        {(['disadvantage', 'normal', 'advantage'] as const).map((m) => (
          <label key={m} className={manual === m ? 'on' : ''}>
            <input type="radio" checked={manual === m} onChange={() => setManual(m)} />
            {m === 'normal' ? 'Normal' : m === 'advantage' ? 'Adv.' : 'Disadv.'}
          </label>
        ))}
      </fieldset>}
      {!secret && <fieldset className="seg" aria-label="How to roll">
        <label className={how === 'roll' ? 'on' : ''}>
          <input type="radio" checked={how === 'roll'} onChange={() => setHow('roll')} />
          Roll for me
        </label>
        <label className={how === 'total' ? 'on' : ''}>
          <input type="radio" checked={how === 'total'} onChange={() => setHow('total')} />
          I rolled
        </label>
      </fieldset>}
      {secret || how === 'roll' ? (
        <label className="field">
          {secret ? 'Your bonus (the d20 is rolled in secret)' : 'Bonus'}
          <input
            type="number"
            inputMode="numeric"
            value={bonus}
            onChange={(e) => {
              setBonus(e.target.value);
              setBonusEdited(true);
            }}
          />
          {suggested !== null && (
            <span className="hint">
              Int {fmt(who!.intMod)} + {profLabel} {fmt(who!.proficiency)} = {fmt(suggested)}
            </span>
          )}
        </label>
      ) : (
        <label className="field">
          {rollModes ? `Total (with ${mode === 'normal' ? 'no advantage' : mode} applied)` : 'Total'}
          <input type="number" inputMode="numeric" value={typed} onChange={(e) => setTyped(e.target.value)} required />
        </label>
      )}
      <button type="submit" className="btn btn--primary">
        {secret ? 'Attempt' : submitLabel ?? (how === 'roll' ? (mode === 'normal' ? 'Roll 1d20' : `Roll 2d20 (${mode})`) : 'Submit')}
      </button>
      {last && <p className="hint">{last}</p>}
    </form>
  );
}

/** Stage 1 name, kept for callers. */
export function HackPanel(props: { ruleset: Ruleset; nodeName: string; dc?: number; onSubmit(check: CheckInput): void; actor?: string }) {
  return <CheckForm ruleset={props.ruleset} title={`Hack ${props.nodeName}`} check={props.ruleset.defaultCheck} dc={props.dc} onSubmit={props.onSubmit} actor={props.actor} />;
}
