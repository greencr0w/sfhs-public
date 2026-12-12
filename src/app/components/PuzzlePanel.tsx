import { useEffect, useState } from 'react';
import { IDS_LEVELS, IDS_SENSORS, MATRIX_CODES, MATRIX_SIZE, PACKET_FIELDS, PACKET_FLAGS, PORTS, PROTOCOLS, PUZZLE_KINDS, PUZZLE_MODES, ROTOR_BYTES, SWEEP_CHANNELS, relayAdjacent, traceBoard, traceEpoch, tracePath } from '../../engine';
import type { Puzzle, PuzzleView } from '../../engine';
import { play } from '../sound';

/**
 * A node's puzzle as something to work: ports to knock, rotors to turn, a
 * relay route to trace, firewall rules to set, or a passphrase to crack.
 * Players only ever get the parts their hints have revealed; the GM also sees
 * the answer.
 */
export function PuzzlePanel({
  puzzle,
  answer,
  canAct,
  sound,
  onSolve,
  startedAt,
}: {
  puzzle: PuzzleView;
  /** GM only: the full puzzle. */
  answer?: Puzzle;
  canAct: boolean;
  sound: boolean;
  onSolve(answer: unknown): void;
  /** When the run started: signal trace boards reroute on this clock. */
  startedAt?: string;
}) {
  const kind = PUZZLE_KINDS.find((k) => k.id === puzzle.kind);
  const mode = PUZZLE_MODES.find((m) => m.id === puzzle.mode);
  const tap = () => sound && play('click');
  return (
    <div className={`puzzle puzzle--${puzzle.kind}`}>
      <p className="puzzle__title">// ICE: {kind?.label ?? 'Puzzle'}</p>
      {puzzle.clue && <blockquote className="puzzle__clue">{puzzle.clue}</blockquote>}
      <p className="hint">
        {kind?.help} {mode?.help}
        {puzzle.mode === 'and' && puzzle.checkPassed ? ' The intrusion is in; now the puzzle.' : ''}
        {puzzle.mode === 'hints' && puzzle.maxHints > 0 && ` Hints: ${puzzle.hints} of ${puzzle.maxHints}.`}
        {puzzle.tries > 0 && ` Wrong answers: ${puzzle.tries}.`}
      </p>
      {puzzle.kind === 'portknock' && <PortKnock p={puzzle} canAct={canAct} tap={tap} onSolve={onSolve} />}
      {puzzle.kind === 'rotors' && <Rotors p={puzzle} canAct={canAct} tap={tap} onSolve={onSolve} />}
      {puzzle.kind === 'routing' && <Routing p={puzzle} canAct={canAct} tap={tap} onSolve={onSolve} />}
      {puzzle.kind === 'firewall' && <Firewall p={puzzle} canAct={canAct} tap={tap} onSolve={onSolve} />}
      {puzzle.kind === 'sweep' && <Sweep p={puzzle} canAct={canAct} tap={tap} onSolve={onSolve} />}
      {puzzle.kind === 'packet' && <Packet p={puzzle} canAct={canAct} tap={tap} onSolve={onSolve} />}
      {puzzle.kind === 'ids' && <Ids p={puzzle} canAct={canAct} tap={tap} onSolve={onSolve} />}
      {puzzle.kind === 'passphrase' && <Passphrase p={puzzle} canAct={canAct} onSolve={onSolve} />}
      {puzzle.kind === 'matrix' && <Matrix p={puzzle} canAct={canAct} tap={tap} onSolve={onSolve} />}
      {puzzle.kind === 'trace' && <Trace p={puzzle} canAct={canAct} tap={tap} onSolve={onSolve} startedAt={startedAt} peek={!!answer} />}
      {answer && <p className="puzzle__gm">GM answer: {answerText(answer)}</p>}
    </div>
  );
}

export function answerText(p: Puzzle): string {
  switch (p.kind) {
    case 'portknock':
      return (p.sequence ?? []).map((n) => PORTS[n] ?? '?').join(' → ');
    case 'rotors':
      return (p.sequence ?? []).map((n, i) => `rotor ${i + 1}: ${ROTOR_BYTES[n] ?? '?'}`).join(', ');
    case 'routing':
      return (p.sequence ?? []).map((n) => `R${n + 1}`).join(' → ') + ' (relays R1-R9, left to right, top to bottom)';
    case 'firewall':
      return (p.rules ?? []).map((r, i) => `rule ${i + 1}: ${r}`).join(', ');
    case 'sweep':
      return (p.sequence ?? []).map(channelName).join(' → ');
    case 'packet':
      return (p.sequence ?? []).map((n, i) => `${PACKET_FIELDS[i]}=${PACKET_FLAGS[n] ?? '?'}`).join(', ');
    case 'ids':
      return (p.sequence ?? []).map((n, i) => `${IDS_SENSORS[i]} ${n}`).join(', ');
    case 'passphrase':
      return `"${p.answer ?? ''}"`;
    case 'matrix':
      return `${(p.sequence ?? []).map((c) => `${MATRIX_CODES[p.grid?.[c] ?? 0]} (row ${Math.floor(c / MATRIX_SIZE) + 1}, col ${(c % MATRIX_SIZE) + 1})`).join(' → ')} uploads every target`;
    case 'trace':
      return `lane ${(p.start ?? 0) + 1} in; the exit changes every time the board reroutes${p.reroute ? ` (${p.reroute} s)` : ''}`;
  }
}

/** Cells a matrix pick list may take next: top row first, then column, row, column... */
function matrixAllowed(seq: number[]): (c: number) => boolean {
  const N = MATRIX_SIZE;
  if (!seq.length) return (c) => Math.floor(c / N) === 0;
  const last = seq.at(-1)!;
  return seq.length % 2 === 1 ? (c) => c % N === last % N && !seq.includes(c) : (c) => Math.floor(c / N) === Math.floor(last / N) && !seq.includes(c);
}

function hasRun(hay: number[], t: number[]) {
  for (let i = 0; i + t.length <= hay.length; i++) if (t.every((v, j) => hay[i + j] === v)) return true;
  return false;
}

/** The code matrix: pick codes along rows and columns to fill the buffer with the target sequences. */
function Matrix({ p, canAct, tap, onSolve }: PartProps) {
  const b = p.board ?? {};
  const grid = b.grid ?? [];
  const buffer = b.buffer ?? 6;
  const targets = b.targets ?? [];
  const [seq, setSeq] = useState<number[]>([]);
  useEffect(() => setSeq([]), [p.tries]);
  const ok = matrixAllowed(seq);
  const codes = seq.map((c) => grid[c]!);
  const hinted = p.revealed.filter((v): v is number => v !== null).map(Number);
  const full = seq.length >= buffer;
  const N = MATRIX_SIZE;
  const axis = !seq.length ? 'row 1' : seq.length % 2 === 1 ? `column ${(seq.at(-1)! % N) + 1}` : `row ${Math.floor(seq.at(-1)! / N) + 1}`;
  return (
    <>
      <div className="matrix">
        <div className="matrix__grid" role="grid" aria-label="Code matrix">
          {grid.map((v, c) => {
            const used = seq.indexOf(c);
            const can = canAct && !full && ok(c);
            const hint = hinted.indexOf(c);
            return (
              <button
                key={c}
                type="button"
                className={`matrix__cell ${used >= 0 ? 'is-used' : ''} ${can ? 'is-ok' : ''} ${hint >= 0 ? 'is-known' : ''}`}
                disabled={!can}
                aria-label={`Row ${Math.floor(c / N) + 1}, column ${(c % N) + 1}: ${MATRIX_CODES[v]}${hint >= 0 ? `, hint: pick ${hint + 1}` : ''}`}
                onClick={() => {
                  tap();
                  setSeq([...seq, c]);
                }}
              >
                {MATRIX_CODES[v]}
                {hint >= 0 && used < 0 && <span className="puzzle__known">{hint + 1}</span>}
              </button>
            );
          })}
        </div>
        <div className="matrix__side">
          <p className="matrix__label">Buffer</p>
          <div className="matrix__buffer">
            {Array.from({ length: buffer }, (_, i) => (
              <span key={i} className={`matrix__slot ${i < codes.length ? 'is-full' : ''}`}>
                {i < codes.length ? MATRIX_CODES[codes[i]!] : '··'}
              </span>
            ))}
          </div>
          <p className="matrix__label">Targets</p>
          <ul className="matrix__targets">
            {targets.map((t, i) => (
              <li key={i} className={hasRun(codes, t) ? 'is-up' : ''}>
                {t.map((v) => MATRIX_CODES[v]).join(' ')} <span className="hint">{i === 0 ? '(needed)' : p.mode === 'edge' ? '(+1)' : '(bonus)'}</span>
              </li>
            ))}
          </ul>
          {canAct && <p className="hint">Next: pick from {axis}.</p>}
        </div>
      </div>
      {canAct && (
        <div className="btn-row">
          <button className="btn" disabled={!seq.length} onClick={() => setSeq([])}>
            Clear
          </button>
          <button className="btn btn--primary" disabled={!seq.length} onClick={() => onSolve(seq)}>
            Upload ({seq.length}/{buffer})
          </button>
        </div>
      )}
    </>
  );
}

/** The signal trace: follow the lit lane through the jumpers and pick the pin it leaves on. */
function Trace({ p, canAct, tap, onSolve, startedAt, peek }: PartProps & { startedAt?: string; peek?: boolean }) {
  const b = p.board ?? {};
  const t0 = startedAt ? Date.parse(startedAt) : 0;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!b.reroute) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [b.reroute]);
  const epoch = traceEpoch(b, now - t0);
  const board = traceBoard(b, epoch);
  const start = b.start ?? 0;
  const left = b.reroute ? Math.ceil((b.reroute * 1000 - ((now - t0) % (b.reroute * 1000))) / 1000) : null;
  const W = 64 + board.cols * 24;
  const H = 12 + board.lanes * 30;
  const y = (l: number) => 21 + l * 30;
  const x = (c: number) => 32 + c * 24 + 12;
  const [shown, setShown] = useState<number | null>(null);
  // The GM can peek at the live route.
  const route = shown === epoch ? tracePath(board, start) : null;
  return (
    <>
      <svg className="trace" viewBox={`0 0 ${W} ${H}`} role="group" aria-label="Circuit board">
        {Array.from({ length: board.lanes }, (_, l) => (
          <line key={`l${l}`} x1={30} x2={W - 30} y1={y(l)} y2={y(l)} className={`trace__lane ${l === start ? 'is-start' : ''}`} />
        ))}
        {board.jumpers.map((col, c) =>
          col.map((l) => (
            <g key={`j${c}-${l}`} className="trace__jumper">
              <line x1={x(c)} x2={x(c)} y1={y(l)} y2={y(l + 1)} />
              <circle cx={x(c)} cy={y(l)} r={3} />
              <circle cx={x(c)} cy={y(l + 1)} r={3} />
            </g>
          )),
        )}
        {board.stubs.map(([c, l], i) => (
          <path key={`s${i}`} className="trace__stub" d={`M${x(c) - 7} ${y(l)} l7 ${l === 0 ? 10 : -10} h6`} />
        ))}
        {route && (
          <path
            className="trace__route"
            d={`M30 ${y(start)} ${route.map((l, c) => `L${x(c)} ${y(c === 0 ? start : route[c - 1]!)} L${x(c)} ${y(l)}`).join(' ')} L${W - 30} ${y(route.at(-1)!)}`}
          />
        )}
        {Array.from({ length: board.lanes }, (_, l) => (
          <g key={`in${l}`} className={`trace__pin trace__pin--in ${l === start ? 'is-lit' : ''}`}>
            <rect x={6} y={y(l) - 9} width={24} height={18} />
            <text x={18} y={y(l) + 5}>{String.fromCharCode(65 + l)}</text>
          </g>
        ))}
        {Array.from({ length: board.lanes }, (_, l) => (
          <g
            key={`out${l}`}
            className={`trace__pin trace__pin--out ${canAct ? 'is-ok' : ''}`}
            role="button"
            aria-label={`Output pin ${l + 1}`}
            tabIndex={canAct ? 0 : -1}
            onClick={() => {
              if (!canAct) return;
              tap();
              onSolve({ exit: l, epoch });
            }}
            onKeyDown={(e) => {
              if (canAct && (e.key === 'Enter' || e.key === ' ')) {
                e.preventDefault();
                onSolve({ exit: l, epoch });
              }
            }}
          >
            <rect x={W - 30} y={y(l) - 9} width={24} height={18} />
            <text x={W - 18} y={y(l) + 5}>{l + 1}</text>
          </g>
        ))}
      </svg>
      <p className="hint">
        The signal enters on pin {String.fromCharCode(65 + start)}. Each jumper moves it to the next lane; dead-end stubs lead nowhere.
        {left !== null && <strong className="trace__clock"> Reroute in {left} s.</strong>}
      </p>
      {peek && shown !== epoch && answerPeek(setShown, epoch)}
    </>
  );
}

function answerPeek(set: (e: number) => void, epoch: number) {
  return (
    <button type="button" className="btn btn--small" onClick={() => set(epoch)}>
      Show the route (GM)
    </button>
  );
}

export const channelName = (n: number) => `CH${String(n).padStart(2, '0')}`;

interface PartProps {
  p: PuzzleView;
  canAct: boolean;
  tap(): void;
  onSolve(answer: unknown): void;
}

/** Twelve ports. Knock on them in order. */
function PortKnock({ p, canAct, tap, onSolve }: PartProps) {
  const [seq, setSeq] = useState<number[]>([]);
  useEffect(() => setSeq([]), [p.tries]);
  return (
    <>
      <div className="puzzle__ports" role="group" aria-label="Ports">
        {PORTS.map((port, i) => {
          const order = seq.indexOf(i);
          const known = p.revealed.indexOf(i);
          return (
            <button
              key={port}
              type="button"
              className={`puzzle__port ${order >= 0 ? 'is-lit' : ''} ${known >= 0 ? 'is-known' : ''}`}
              disabled={!canAct || order >= 0 || seq.length >= p.length}
              aria-label={`Port ${port}${order >= 0 ? `, knock ${order + 1}` : ''}${known >= 0 ? `, hint: knock ${known + 1}` : ''}`}
              onClick={() => {
                tap();
                setSeq([...seq, i]);
              }}
            >
              :{port}
              {order >= 0 && <span className="puzzle__order">{order + 1}</span>}
              {known >= 0 && order < 0 && <span className="puzzle__known">{known + 1}</span>}
            </button>
          );
        })}
      </div>
      <Known p={p} render={(v) => `:${PORTS[Number(v)]}`} />
      {canAct && (
        <div className="btn-row">
          <button className="btn" disabled={!seq.length} onClick={() => setSeq([])}>
            Clear
          </button>
          <button className="btn btn--primary" disabled={seq.length !== p.length} onClick={() => onSolve(seq)}>
            Send knock ({seq.length}/{p.length})
          </button>
        </div>
      )}
    </>
  );
}

/** Cipher rotors, each with eight bytes. */
function Rotors({ p, canAct, tap, onSolve }: PartProps) {
  const [pos, setPos] = useState<number[]>(() => p.revealed.map((v) => (v === null ? 0 : Number(v))));
  useEffect(() => setPos((old) => p.revealed.map((v, i) => (v === null ? (old[i] ?? 0) : Number(v)))), [p.revealed.join(',')]);
  const n = ROTOR_BYTES.length;
  const turn = (r: number, d: number) => {
    if (p.revealed[r] !== null) return;
    tap();
    setPos(pos.map((v, i) => (i === r ? (v + d + n) % n : v)));
  };
  return (
    <>
      <div className="puzzle__rotors" role="group" aria-label="Rotors">
        {pos.map((v, r) => {
          const set = p.revealed[r] !== null;
          return (
            <div key={r} className={`puzzle__rotor ${set ? 'is-known' : ''}`}>
              <button className="btn btn--small" aria-label={`Turn rotor ${r + 1} up`} disabled={!canAct || set} onClick={() => turn(r, -1)}>
                ▲
              </button>
              <span className="puzzle__drum" aria-label={`Rotor ${r + 1}: ${ROTOR_BYTES[v]}`}>
                <span className="puzzle__drum-off">{ROTOR_BYTES[(v + n - 1) % n]}</span>
                <span className="puzzle__drum-on">{ROTOR_BYTES[v]}</span>
                <span className="puzzle__drum-off">{ROTOR_BYTES[(v + 1) % n]}</span>
              </span>
              <button className="btn btn--small" aria-label={`Turn rotor ${r + 1} down`} disabled={!canAct || set} onClick={() => turn(r, 1)}>
                ▼
              </button>
              {set && <span className="hint">locked</span>}
            </div>
          );
        })}
      </div>
      {canAct && (
        <div className="btn-row">
          <button className="btn btn--primary" onClick={() => onSolve(pos)}>
            Commit key
          </button>
        </div>
      )}
    </>
  );
}

/** A 3 x 3 relay mesh. Route hop by hop to neighbouring relays. */
function Routing({ p, canAct, tap, onSolve }: PartProps) {
  const [path, setPath] = useState<number[]>([]);
  useEffect(() => setPath([]), [p.tries]);
  const xy = (i: number) => [((i % 3) - 1) * 60, (Math.floor(i / 3) - 1) * 60] as const;
  const guide = p.revealed.filter((v): v is number => v !== null).map(Number);
  const line = (pts: number[]) => pts.map((i, k) => `${k ? 'L' : 'M'}${xy(i)[0]} ${xy(i)[1]}`).join(' ');
  return (
    <>
      <svg className="puzzle__mesh" viewBox="-100 -100 200 200" role="group" aria-label="Relay mesh">
        {Array.from({ length: 9 }, (_, a) =>
          Array.from({ length: 9 }, (_, b) =>
            b > a && relayAdjacent(a, b) ? <line key={`${a}-${b}`} x1={xy(a)[0]} y1={xy(a)[1]} x2={xy(b)[0]} y2={xy(b)[1]} className="puzzle__link" /> : null,
          ),
        )}
        {guide.length > 1 && <path d={line(guide)} className="puzzle__guide" />}
        {path.length > 1 && <path d={line(path)} className="puzzle__trace" />}
        {Array.from({ length: 9 }, (_, i) => {
          const [x, y] = xy(i);
          const ok = canAct && !path.includes(i) && (path.length === 0 || relayAdjacent(path.at(-1)!, i)) && path.length < p.length;
          return (
            <g
              key={i}
              className={`puzzle__relay ${path.includes(i) ? 'is-lit' : ''} ${ok ? 'is-ok' : ''} ${guide[0] === i ? 'is-start' : ''}`}
              transform={`translate(${x} ${y})`}
              onClick={() => {
                if (!ok) return;
                tap();
                setPath([...path, i]);
              }}
              role="button"
              aria-label={`Relay ${i + 1}`}
            >
              <rect x={-15} y={-15} width={30} height={30} />
              <text y={5}>R{i + 1}</text>
            </g>
          );
        })}
      </svg>
      <Known p={p} render={(v) => `R${Number(v) + 1}`} />
      {canAct && (
        <div className="btn-row">
          <button className="btn" disabled={!path.length} onClick={() => setPath([])}>
            Drop route
          </button>
          <button className="btn btn--primary" disabled={path.length !== p.length} onClick={() => onSolve(path)}>
            Send packet ({path.length}/{p.length})
          </button>
        </div>
      )}
    </>
  );
}

/** Firewall rule slots, each taking one protocol. */
function Firewall({ p, canAct, tap, onSolve }: PartProps) {
  const [vals, setVals] = useState<string[]>(() => p.revealed.map((v) => (v === null ? '' : String(v))));
  useEffect(() => setVals((old) => p.revealed.map((v, i) => (v === null ? (old[i] ?? '') : String(v)))), [p.revealed.join(',')]);
  return (
    <>
      <ol className="puzzle__rules">
        {vals.map((v, i) => (
          <li key={i} className={p.revealed[i] !== null ? 'is-known' : ''}>
            <span className="puzzle__rule-head">ALLOW</span>
            <select
              value={v}
              disabled={!canAct || p.revealed[i] !== null}
              aria-label={`Rule ${i + 1}`}
              onChange={(e) => {
                tap();
                setVals(vals.map((x, j) => (j === i ? e.target.value : x)));
              }}
            >
              <option value="">----</option>
              {PROTOCOLS.map((proto) => (
                <option key={proto} value={proto}>
                  {proto}
                </option>
              ))}
            </select>
          </li>
        ))}
      </ol>
      {canAct && (
        <div className="btn-row">
          <button className="btn btn--primary" disabled={vals.some((v) => !v)} onClick={() => onSolve(vals)}>
            Push ruleset
          </button>
        </div>
      )}
    </>
  );
}

/** A tuning dial with 40 channels. Tune, lock the channel, repeat. */
function Sweep({ p, canAct, tap, onSolve }: PartProps) {
  const [ch, setCh] = useState(0);
  const [seq, setSeq] = useState<number[]>([]);
  useEffect(() => setSeq([]), [p.tries]);
  const turn = (d: number) => {
    tap();
    setCh((ch + d + SWEEP_CHANNELS) % SWEEP_CHANNELS);
  };
  const a = (ch / SWEEP_CHANNELS) * 360;
  return (
    <>
      <div className="puzzle__sweep">
        <svg className="puzzle__dial" viewBox="-60 -60 120 120" aria-hidden="true">
          <circle r={52} className="puzzle__dial-face" />
          {Array.from({ length: SWEEP_CHANNELS }, (_, i) => {
            const t = (i / SWEEP_CHANNELS) * Math.PI * 2 - Math.PI / 2;
            const long = i % 5 === 0;
            return <line key={i} x1={Math.cos(t) * (long ? 40 : 45)} y1={Math.sin(t) * (long ? 40 : 45)} x2={Math.cos(t) * 50} y2={Math.sin(t) * 50} className={`puzzle__tick ${long ? 'is-long' : ''}`} />;
          })}
          <line x1={0} y1={0} x2={0} y2={-38} className="puzzle__needle" style={{ transform: `rotate(${a}deg)` }} />
          <circle r={5} className="puzzle__hub" />
        </svg>
        <div className="stack">
          <span className="puzzle__readout" aria-live="polite">
            {channelName(ch)}
          </span>
          {canAct && (
            <div className="btn-row">
              <button className="btn btn--small" aria-label="Tune down 5" onClick={() => turn(-5)}>
                ◀◀
              </button>
              <button className="btn btn--small" aria-label="Tune down" onClick={() => turn(-1)}>
                ◀
              </button>
              <button className="btn btn--small" aria-label="Tune up" onClick={() => turn(1)}>
                ▶
              </button>
              <button className="btn btn--small" aria-label="Tune up 5" onClick={() => turn(5)}>
                ▶▶
              </button>
            </div>
          )}
          <p className="puzzle__known-row">
            Hops:{' '}
            {Array.from({ length: p.length }, (_, i) => (
              <span key={i} className="puzzle__slot">
                {seq[i] !== undefined ? channelName(seq[i]!) : p.revealed[i] !== null ? <em>{channelName(Number(p.revealed[i]))}</em> : '----'}
              </span>
            ))}
          </p>
        </div>
      </div>
      {canAct && (
        <div className="btn-row">
          <button className="btn" disabled={!seq.length} onClick={() => setSeq([])}>
            Clear
          </button>
          <button className="btn" disabled={seq.length >= p.length || seq.at(-1) === ch} onClick={() => (tap(), setSeq([...seq, ch]))}>
            Lock {channelName(ch)}
          </button>
          <button className="btn btn--primary" disabled={seq.length !== p.length} onClick={() => onSolve(seq)}>
            Handshake ({seq.length}/{p.length})
          </button>
        </div>
      )}
    </>
  );
}

/** Header flag fields, each two bits. */
function Packet({ p, canAct, tap, onSolve }: PartProps) {
  const [vals, setVals] = useState<number[]>(() => p.revealed.map((v) => (v === null ? 0 : Number(v))));
  useEffect(() => setVals((old) => p.revealed.map((v, i) => (v === null ? (old[i] ?? 0) : Number(v)))), [p.revealed.join(',')]);
  return (
    <>
      <div className="puzzle__packet" role="group" aria-label="Header fields">
        {vals.map((v, i) => {
          const known = p.revealed[i] !== null;
          return (
            <button
              key={i}
              type="button"
              className={`puzzle__field ${known ? 'is-known' : ''} ${v ? 'is-lit' : ''}`}
              disabled={!canAct || known}
              aria-label={`${PACKET_FIELDS[i]} flag ${PACKET_FLAGS[v]}`}
              onClick={() => {
                tap();
                setVals(vals.map((x, j) => (j === i ? (x + 1) % PACKET_FLAGS.length : x)));
              }}
            >
              <span className="puzzle__field-name">{PACKET_FIELDS[i]}</span>
              <span className="puzzle__field-val">{PACKET_FLAGS[v]}</span>
            </button>
          );
        })}
      </div>
      <p className="hint">Click a field to cycle 00 → 01 → 10 → 11.</p>
      {canAct && (
        <div className="btn-row">
          <button className="btn btn--primary" onClick={() => onSolve(vals)}>
            Inject packet
          </button>
        </div>
      )}
    </>
  );
}

/** Sensor sliders, 1 to 5. */
function Ids({ p, canAct, tap, onSolve }: PartProps) {
  const [vals, setVals] = useState<number[]>(() => p.revealed.map((v) => (v === null ? 1 : Number(v))));
  useEffect(() => setVals((old) => p.revealed.map((v, i) => (v === null ? (old[i] ?? 1) : Number(v)))), [p.revealed.join(',')]);
  return (
    <>
      <div className="puzzle__ids" role="group" aria-label="Sensors">
        {vals.map((v, i) => {
          const known = p.revealed[i] !== null;
          return (
            <label key={i} className={`puzzle__sensor ${known ? 'is-known' : ''}`}>
              <span className="puzzle__bars" aria-hidden="true">
                {Array.from({ length: IDS_LEVELS }, (_, k) => (
                  <span key={k} className={IDS_LEVELS - k <= v ? 'is-on' : ''} />
                ))}
              </span>
              <input
                type="range"
                min={1}
                max={IDS_LEVELS}
                value={v}
                disabled={!canAct || known}
                aria-label={`${IDS_SENSORS[i]} threshold`}
                onChange={(e) => {
                  tap();
                  setVals(vals.map((x, j) => (j === i ? Number(e.target.value) : x)));
                }}
              />
              <span>
                {IDS_SENSORS[i]} {v}
              </span>
            </label>
          );
        })}
      </div>
      {canAct && (
        <div className="btn-row">
          <button className="btn btn--primary" onClick={() => onSolve(vals)}>
            Arm thresholds
          </button>
        </div>
      )}
    </>
  );
}

function Passphrase({ p, canAct, onSolve }: Omit<PartProps, 'tap'>) {
  const [text, setText] = useState('');
  useEffect(() => setText(''), [p.tries]);
  return (
    <>
      <p className="puzzle__letters" aria-label="Characters recovered">
        {p.revealed.map((c, i) => (
          <span key={i} className={c === ' ' ? 'is-space' : ''}>
            {c === null ? '_' : c}
          </span>
        ))}
      </p>
      {canAct && (
        <form
          className="inline-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim()) onSolve(text);
          }}
        >
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Passphrase" aria-label="Passphrase" autoComplete="off" />
          <button className="btn btn--primary">Submit</button>
        </form>
      )}
    </>
  );
}

/** What hints have revealed so far, for sequence puzzles. */
function Known({ p, render }: { p: PuzzleView; render(v: number | string): React.ReactNode }) {
  if (!p.revealed.some((v) => v !== null)) return null;
  return (
    <p className="puzzle__known-row">
      Recovered:{' '}
      {p.revealed.map((v, i) => (
        <span key={i} className="puzzle__slot">
          {v === null ? '??' : render(v)}
        </span>
      ))}
    </p>
  );
}
