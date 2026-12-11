import { useEffect, useState } from 'react';
import { IDS_SENSORS, PACKET_FIELDS, PACKET_FLAGS, PORTS, PROTOCOLS, PUZZLE_KINDS, PUZZLE_MODES, ROTOR_BYTES, cipherClue, puzzleProblems, randomPuzzle } from '../../engine';
import type { Puzzle, PuzzleKind } from '../../engine';
import { answerText } from './PuzzlePanel';

/** Editor for a node's puzzle: kind, how it combines with the check, the clue and the answer. */
export function PuzzleEditor({ puzzle, onChange }: { puzzle: Puzzle | undefined; onChange(p: Puzzle | undefined): void }) {
  const [shift, setShift] = useState(3);
  if (!puzzle) {
    return (
      <label className="check" title="Hackers must solve an ICE puzzle as well as (or instead of) making the check">
        <input type="checkbox" checked={false} onChange={() => onChange(randomPuzzle('portknock'))} /> Add a puzzle (ICE minigame)
      </label>
    );
  }
  const problems = puzzleProblems(puzzle);
  const set = (patch: Partial<Puzzle>) => onChange({ ...puzzle, ...patch });
  const numbered = ['portknock', 'rotors', 'routing', 'sweep', 'packet', 'ids'].includes(puzzle.kind);
  return (
    <fieldset className="puzzle-edit">
      <legend>
        <label className="check">
          <input type="checkbox" checked onChange={() => onChange(undefined)} /> Puzzle
        </label>
      </legend>
      <label className="field">
        Kind
        <select value={puzzle.kind} onChange={(e) => onChange(randomPuzzle(e.target.value as PuzzleKind, puzzle.mode))}>
          {PUZZLE_KINDS.map((k) => (
            <option key={k.id} value={k.id}>
              {k.label}
            </option>
          ))}
        </select>
        <span className="hint">{PUZZLE_KINDS.find((k) => k.id === puzzle.kind)?.help}</span>
      </label>
      <label className="field">
        With the check
        <select value={puzzle.mode} onChange={(e) => set({ mode: e.target.value as Puzzle['mode'] })}>
          {PUZZLE_MODES.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
        </select>
        <span className="hint">{PUZZLE_MODES.find((m) => m.id === puzzle.mode)?.help}</span>
      </label>
      <label className="field">
        Clue <span className="hint">(players see this: a riddle, a sticky note, an intercepted message)</span>
        <textarea rows={3} value={puzzle.clue} onChange={(e) => set({ clue: e.target.value })} />
      </label>
      {numbered && <NumberList puzzle={puzzle} onChange={(sequence) => set({ sequence })} />}
      {puzzle.kind === 'passphrase' && (
        <>
          <label className="field">
            Passphrase
            <input value={puzzle.answer ?? ''} autoComplete="off" onChange={(e) => set({ answer: e.target.value })} />
          </label>
          <div className="inline-form">
            <label className="field field--inline">
              Shift
              <input type="number" min={1} max={25} value={shift} onChange={(e) => setShift(Math.max(1, Math.min(25, Number(e.target.value) || 1)))} />
            </label>
            <button type="button" className="btn btn--small" disabled={!puzzle.answer} onClick={() => set({ clue: cipherClue(puzzle.answer ?? '', shift) })}>
              Write the clue as a Caesar cipher
            </button>
          </div>
        </>
      )}
      {puzzle.kind === 'firewall' && (
        <div className="field">
          Rule slots
          <div className="btn-row">
            {(puzzle.rules ?? []).map((r, i) => (
              <select key={i} value={r} aria-label={`Rule ${i + 1}`} onChange={(e) => set({ rules: (puzzle.rules ?? []).map((x, j) => (j === i ? e.target.value : x)) })}>
                {PROTOCOLS.map((x) => (
                  <option key={x} value={x}>
                    {x}
                  </option>
                ))}
              </select>
            ))}
            <button type="button" className="btn btn--small" disabled={(puzzle.rules ?? []).length >= 6} onClick={() => set({ rules: [...(puzzle.rules ?? []), 'SSH'] })}>
              + rule
            </button>
            <button type="button" className="btn btn--small" disabled={(puzzle.rules ?? []).length <= 1} onClick={() => set({ rules: (puzzle.rules ?? []).slice(0, -1) })}>
              − rule
            </button>
          </div>
        </div>
      )}
      <p className="hint">Answer: {answerText(puzzle)}</p>
      {numbered && (
        <button type="button" className="btn btn--small" onClick={() => onChange({ ...randomPuzzle(puzzle.kind, puzzle.mode), clue: puzzle.clue })}>
          New random answer
        </button>
      )}
      <p className="hint">The answer is never sent to players. Shared templates do include it, like passwords.</p>
      {problems.map((p) => (
        <p key={p} className="banner banner--error">
          {p}
        </p>
      ))}
    </fieldset>
  );
}

/** The answer of a port knock, rotor or routing puzzle, typed as players see it. */
function NumberList({ puzzle, onChange }: { puzzle: Puzzle; onChange(seq: number[]): void }) {
  const seq = puzzle.sequence ?? [];
  const show = (n: number) =>
    puzzle.kind === 'portknock'
      ? String(PORTS[n] ?? '?')
      : puzzle.kind === 'rotors'
        ? (ROTOR_BYTES[n] ?? '?')
        : puzzle.kind === 'packet'
          ? (PACKET_FLAGS[n] ?? '?')
          : puzzle.kind === 'routing'
            ? String(n + 1)
            : String(n);
  const parse = (x: string): number =>
    puzzle.kind === 'portknock'
      ? PORTS.indexOf(Number(x) as (typeof PORTS)[number])
      : puzzle.kind === 'rotors'
        ? ROTOR_BYTES.indexOf(x.toUpperCase() as (typeof ROTOR_BYTES)[number])
        : puzzle.kind === 'packet'
          ? PACKET_FLAGS.indexOf(x as (typeof PACKET_FLAGS)[number])
          : puzzle.kind === 'routing'
            ? Number(x) - 1
            : x.trim() === '' ? NaN : Number(x);
  const [text, setText] = useState(seq.map(show).join(', '));
  useEffect(() => setText(seq.map(show).join(', ')), [seq.join(',')]);
  const label =
    puzzle.kind === 'portknock'
      ? `Ports in order (from ${PORTS.join(', ')})`
      : puzzle.kind === 'rotors'
        ? `Byte on each rotor (from ${ROTOR_BYTES.join(', ')})`
        : puzzle.kind === 'sweep'
          ? 'Channels in hop order (0 to 39)'
          : puzzle.kind === 'packet'
            ? `Flag per field, in order ${PACKET_FIELDS.join(', ')} (00, 01, 10 or 11)`
            : puzzle.kind === 'ids'
              ? `Threshold per sensor, in order ${IDS_SENSORS.join(', ')} (1 to 5)`
              : 'Relays in hop order (1-9; 1-3 across the top, 7-9 across the bottom)';
  return (
    <label className="field">
      {label} <span className="hint">separated by commas</span>
      <input
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          const nums = e.target.value.split(/[\s,]+/).filter(Boolean).map(parse);
          if (nums.every((n) => Number.isInteger(n) && n >= 0)) onChange(nums);
        }}
      />
    </label>
  );
}
