import { describe, expect, it } from 'vitest';
import {
  COMPLICATIONS,
  MATRIX_CODES,
  applyAction,
  buildView,
  checkAnswer,
  exportEncounter,
  importFile,
  matrixPathOk,
  matrixUploads,
  puzzleProblems,
  randomPuzzle,
  seededRng,
  startSession,
  traceExit,
  updateNode,
} from '../src/engine';
import type { Action, ActionContext, Encounter, Puzzle, Session } from '../src/engine';
import { eg, sampleNetwork, total } from './helpers';

const T0 = Date.parse('2026-12-12T00:00:00Z');
const gm = (enc: Encounter, s: Session, a: Action, extra: Partial<ActionContext> = {}) => applyAction(enc, s, eg, a, { role: 'gm', actor: 'h1', now: T0, ...extra });
const hacker = (enc: Encounter, s: Session, a: Action, extra: Partial<ActionContext> = {}) => applyAction(enc, s, eg, a, { role: 'hacker', actor: 'h1', now: T0, ...extra });
const start = (enc: Encounter) => startSession(enc, eg, new Date(T0));

describe('code matrix', () => {
  it('random matrices are solvable and their planted path uploads every target', () => {
    for (let i = 0; i < 50; i++) {
      const p = randomPuzzle('matrix', 'edge', seededRng(i));
      expect(puzzleProblems(p)).toEqual([]);
      expect(matrixUploads(p, p.sequence!)).toEqual([0, 1, 2]);
    }
  });

  it('picks start on the top row and alternate column, row, column', () => {
    expect(matrixPathOk([2, 7, 5], 6)).toBe(true); // row 0 col 2, down col 2 to row 1, along row 1 to col 0
    expect(matrixPathOk([7], 6)).toBe(false); // not the top row
    expect(matrixPathOk([2, 3], 6)).toBe(false); // second pick must share the column
    expect(matrixPathOk([2, 7, 12], 6)).toBe(false); // third pick must share the row
    expect(matrixPathOk([2, 7, 2], 6)).toBe(false); // no cell twice
    expect(matrixPathOk([0, 5, 6, 1, 2, 7, 8], 6)).toBe(false); // over the buffer
  });

  it('needs the first target; the others are extras', () => {
    const grid = Array(25).fill(0);
    grid[2] = 1;
    grid[7] = 2;
    grid[5] = 3;
    const p: Puzzle = { kind: 'matrix', mode: 'edge', clue: '', grid, targets: [[1, 2], [2, 3]], buffer: 4 };
    expect(checkAnswer(p, [2, 7])).toBe(true);
    expect(matrixUploads(p, [2, 7, 5])).toEqual([0, 1]);
    expect(checkAnswer(p, [0, 5])).toBe(false);
    expect(MATRIX_CODES).toHaveLength(6);
  });
});

describe('signal trace', () => {
  const p: Puzzle = { kind: 'trace', mode: 'edge', clue: '', lanes: 6, cols: 10, start: 2, seed: 99, reroute: 20 };
  it('accepts the exit for the board in play (or the one just before)', () => {
    const exit = traceExit(p, 3);
    expect(checkAnswer(p, { exit, epoch: 3 }, { epoch: 3 })).toBe(true);
    expect(checkAnswer(p, { exit, epoch: 3 }, { epoch: 4 })).toBe(true);
    expect(checkAnswer(p, { exit, epoch: 3 }, { epoch: 5 })).toBe(false);
    expect(checkAnswer(p, { exit: (exit + 1) % 6, epoch: 3 }, { epoch: 3 })).toBe(false);
    expect(checkAnswer(p, 3)).toBe(false);
  });
  it('gives no hints, so hint mode is refused', () => {
    expect(puzzleProblems({ ...p, mode: 'hints' })).toContain('A signal trace gives no hints. Pick another mode.');
    expect(puzzleProblems(p)).toEqual([]);
  });
});

describe('edge-mode puzzles', () => {
  it('solving gives advantage on the next check, which the server adds to secret rolls', () => {
    const { enc: base, ids } = sampleNetwork();
    const puzzle = randomPuzzle('matrix', 'edge', seededRng(5));
    const enc = updateNode(base, ids.dir!, { puzzle });
    let s = start(enc);
    // The check still opens the node on its own.
    expect(buildView(enc, s, eg).nodes.find((n) => n.id === ids.dir)!.hackable).toBe(true);
    s = hacker(enc, s, { type: 'solvePuzzle', nodeId: ids.dir!, answer: puzzle.sequence });
    const v = buildView(enc, s, eg).nodes.find((n) => n.id === ids.dir)!;
    expect(v.edge).toMatchObject({ advantage: true, bonus: 2 });
    expect(JSON.stringify(buildView(enc, s, eg))).not.toMatch(/"sequence":/);
    s = hacker(enc, s, { type: 'hack', nodeId: ids.dir!, check: { total: 0, mode: 'normal', bonus: 3, request: true } }, { secretRolls: true, rng: seededRng(1) });
    const used = s.log.find((l) => l.event === 'edge-used');
    expect(used?.text).toContain('advantage and +2');
    const roll = s.log.find((l) => l.event === 'hack-success' || l.event === 'hack-failure')!;
    expect(roll).toBeTruthy();
    expect(s.nodes[ids.dir!]!.edge).toBeUndefined();
  });

  it('wrong answers cost a try, not a failure, and three burn the edge', () => {
    const { enc: base, ids } = sampleNetwork();
    const enc = updateNode(base, ids.dir!, { puzzle: randomPuzzle('matrix', 'edge', seededRng(6)) });
    let s = start(enc);
    for (let i = 0; i < 3; i++) s = hacker(enc, s, { type: 'solvePuzzle', nodeId: ids.dir!, answer: [0] });
    expect(s.failures).toBe(0);
    expect(buildView(enc, s, eg).nodes.find((n) => n.id === ids.dir)!.puzzle!.burned).toBe(true);
    expect(() => hacker(enc, s, { type: 'solvePuzzle', nodeId: ids.dir!, answer: [0] })).toThrow(/burned/);
  });
});

describe('heist planning', () => {
  const plan = () => {
    const { enc: base, ids } = sampleNetwork();
    const enc: Encounter = { ...base, planning: { rolls: 2, dc: 12 }, sweepRounds: 3 };
    return { enc, ids };
  };

  it('holds the run (and the sweep) until the GM starts it', () => {
    const { enc, ids } = plan();
    let s = start(enc);
    expect(s.sweep).toBeFalsy();
    expect(() => hacker(enc, s, { type: 'hack', nodeId: ids.dir!, check: total(30) })).toThrow();
    expect(() => gm(enc, s, { type: 'nextRound' })).toThrow(/not started/);
    s = gm(enc, s, { type: 'gmStartRun' });
    expect(s.sweep?.remaining).toBe(3);
    s = hacker(enc, s, { type: 'hack', nodeId: ids.dir!, check: total(30) });
    expect(s.nodes[ids.dir!]!.unlocked).toBe(true);
  });

  it('scouting earns intel to map nodes, prep exploits and buy edges', () => {
    const { enc, ids } = plan();
    let s = start(enc);
    s = hacker(enc, s, { type: 'scout', check: total(22) }); // beats by 10: 2 intel
    s = applyAction(enc, s, eg, { type: 'scout', check: total(5) }, { role: 'spectator', now: T0 });
    expect(s.planning).toMatchObject({ rollsLeft: 0, intel: 2 });
    expect(() => hacker(enc, s, { type: 'scout', check: total(30) })).toThrow(/No scouting/);
    s = hacker(enc, s, { type: 'spendIntel', use: 'prep', nodeId: ids.dir! });
    s = hacker(enc, s, { type: 'spendIntel', use: 'edge', nodeId: ids.dir! });
    const v = buildView(enc, s, eg, { gm: true }).nodes.find((n) => n.id === ids.dir)!;
    expect(v.dcMod).toBe(-2);
    expect(v.edge?.advantage).toBe(true);
    expect(v.dc).toBe(eg.nodeDc(enc.nodes.find((n) => n.id === ids.dir)!, { encounter: enc, session: s }) - 2);
    expect(() => hacker(enc, s, { type: 'spendIntel', use: 'reveal' })).toThrow(/No intel/);
  });

  it('players cannot spend intel on nodes they have not found', () => {
    const { enc, ids } = plan();
    let s = start(enc);
    s = hacker(enc, s, { type: 'scout', check: total(30) });
    expect(() => hacker(enc, s, { type: 'spendIntel', use: 'prep', nodeId: ids.deep! })).toThrow(/No such node/);
    s = hacker(enc, s, { type: 'spendIntel', use: 'reveal' });
    // dir and fw are visible from the entry; the next layer is mapped.
    expect(s.log.at(-1)!.event).toBe('intel-reveal');
  });
});

describe('complications deck', () => {
  it('draws every N rounds without repeats until the pile runs out', () => {
    const { enc: base } = sampleNetwork();
    const enc: Encounter = { ...base, complications: { every: 1 }, heatLimit: 20 };
    let s = start(enc);
    const rng = seededRng(3);
    for (let i = 0; i < 10; i++) s = gm(enc, s, { type: 'nextRound' }, { rng });
    const drawn = s.deck!.drawn.map((d) => d.card);
    expect(drawn).toHaveLength(10);
    expect(new Set(drawn).size).toBe(10);
    expect(drawn).not.toContain('rival-surge'); // no rival on this network
    s = gm(enc, s, { type: 'nextRound' }, { rng });
    expect(s.deck!.drawn).toHaveLength(11);
    expect(buildView(enc, s, eg).deck!.drawn.length).toBeLessThanOrEqual(6);
  });

  it('only GMs draw by hand, and a power flicker gives the next hack disadvantage', () => {
    const { enc: base, ids } = sampleNetwork();
    const enc: Encounter = { ...base, complications: { every: 0, cards: ['power-flicker'] } };
    let s = start(enc);
    expect(() => hacker(enc, s, { type: 'gmDrawComplication' })).toThrow();
    s = gm(enc, s, { type: 'gmDrawComplication' });
    expect(buildView(enc, s, eg).nextCheck).toMatchObject({ disadvantage: true });
    s = hacker(enc, s, { type: 'hack', nodeId: ids.dir!, check: { total: 0, mode: 'advantage', bonus: 0, request: true } }, { secretRolls: true, rng: seededRng(2) });
    expect(s.nextCheck).toBeNull();
    expect(s.log.some((l) => l.event === 'edge-used')).toBe(true);
  });

  it('every card can be drawn without errors', () => {
    const { enc: base, ids } = sampleNetwork();
    for (const c of COMPLICATIONS) {
      const enc: Encounter = { ...base, complications: { every: 0, cards: [c.id] }, rival: { name: 'Nyx', bonus: 5, targetId: ids.deep }, heatLimit: 6, sweepRounds: 3 };
      const s = gm(enc, start(enc), { type: 'gmDrawComplication' });
      expect(s.deck!.drawn[0]!.card).toBe(c.id);
    }
  });
});

describe('rival hacker', () => {
  const race = () => {
    const { enc: base, ids } = sampleNetwork();
    const enc: Encounter = { ...base, rival: { name: 'Nyx', bonus: 30, targetId: ids.deep } };
    return { enc, ids };
  };

  it('moves a node a round and wins at the target', () => {
    const { enc, ids } = race();
    let s = start(enc);
    for (let i = 0; i < 3; i++) s = gm(enc, s, { type: 'nextRound' }, { rng: seededRng(i) });
    expect(s.rival!.at).toBe(ids.deep);
    expect(s.rival!.won).toBe(true);
    expect(buildView(enc, s, eg).rival).toMatchObject({ won: true, stepsLeft: 0 });
    // Players don't learn the name of a target they haven't found.
    expect(buildView(enc, s, eg).rival!.targetName).toBeUndefined();
  });

  it('a counter-hack knocks them back and stalls them', () => {
    const { enc, ids } = race();
    let s = start(enc);
    s = gm(enc, s, { type: 'nextRound' }, { rng: seededRng(1) });
    s = gm(enc, s, { type: 'nextRound' }, { rng: seededRng(1) });
    expect(s.rival!.at).toBe(ids.open);
    s = hacker(enc, s, { type: 'counterRival', check: total(60) });
    expect(s.rival).toMatchObject({ at: ids.fw, stalled: 1, knocks: 1 });
    s = gm(enc, s, { type: 'nextRound' });
    expect(s.rival!.at).toBe(ids.fw);
    expect(buildView(enc, s, eg).rival!.dc).toBe(10 + 30 + 1);
  });

  it('settings survive export and import', () => {
    const { enc, ids } = race();
    const full: Encounter = { ...enc, timingBar: true, planning: { rolls: 3, dc: 14 }, complications: { every: 2, cards: ['honeypot', 'nope'] } };
    const back = importFile(exportEncounter(full))[0]!;
    expect(back.timingBar).toBe(true);
    expect(back.planning).toEqual({ rolls: 3, dc: 14 });
    expect(back.complications).toEqual({ every: 2, cards: ['honeypot'] });
    expect(back.rival).toEqual({ name: 'Nyx', bonus: 20, targetId: ids.deep });
  });
});
