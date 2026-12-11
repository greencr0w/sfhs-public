import { describe, expect, it } from 'vitest';
import {
  applyAction,
  buildView,
  caesar,
  checkAnswer,
  cipherClue,
  importFile,
  maxHints,
  puzzleProblems,
  puzzleView,
  randomPuzzle,
  seededRng,
  startSession,
  validateGraph,
} from '../src/engine';
import type { Action, ActionContext, Encounter, Puzzle, Session } from '../src/engine';
import { eg, sampleNetwork, total } from './helpers';

function withPuzzle(puzzle: Puzzle, on: 'dir' | 'fw' = 'dir') {
  const { enc, ids } = sampleNetwork();
  const e: Encounter = { ...enc, nodes: enc.nodes.map((n) => (n.id === ids[on] ? { ...n, puzzle } : n)) };
  return { enc: e, ids, id: ids[on]! };
}

const act = (enc: Encounter, s: Session, a: Action, ctx: Partial<ActionContext> = {}) => applyAction(enc, s, eg, a, { role: 'hacker', actor: 'h1', rng: seededRng(3), ...ctx });
const events = (s: Session) => s.log.map((l) => l.event);

const knock: Puzzle = { kind: 'portknock', mode: 'and', clue: 'mail, web, old ways', sequence: [3, 5, 2] };

describe('node puzzles', () => {
  it('"and": a successful hack alone does not open the node; the puzzle then does', () => {
    const { enc, id } = withPuzzle(knock);
    let s = startSession(enc, eg);
    s = act(enc, s, { type: 'hack', nodeId: id, check: total(30) });
    expect(s.nodes[id]!.unlocked).toBe(false);
    expect(s.nodes[id]!.checkPassed).toBe(true);
    expect(events(s)).toContain('puzzle-check');
    // Nothing left for the check to do; the map says why.
    const v = buildView(enc, s, eg).nodes.find((n) => n.id === id)!;
    expect(v.hackable).toBe(false);
    expect(v.puzzle!.workable).toBe(true);
    expect(() => act(enc, s, { type: 'hack', nodeId: id, check: total(30) })).toThrow(/puzzle/);
    s = act(enc, s, { type: 'solvePuzzle', nodeId: id, answer: [3, 5, 2] });
    expect(s.nodes[id]!.unlocked).toBe(true);
  });

  it('"and": solving first leaves the hack check, which then opens it', () => {
    const { enc, id } = withPuzzle(knock);
    let s = act(enc, startSession(enc, eg), { type: 'solvePuzzle', nodeId: id, answer: [3, 5, 2] });
    expect(s.nodes[id]!.unlocked).toBe(false);
    s = act(enc, s, { type: 'hack', nodeId: id, check: total(30) });
    expect(s.nodes[id]!.unlocked).toBe(true);
  });

  it('"or": either the check or the puzzle opens it', () => {
    const { enc, id } = withPuzzle({ ...knock, mode: 'or' });
    const s = startSession(enc, eg);
    expect(act(enc, s, { type: 'hack', nodeId: id, check: total(30) }).nodes[id]!.unlocked).toBe(true);
    expect(act(enc, s, { type: 'solvePuzzle', nodeId: id, answer: [3, 5, 2] }).nodes[id]!.unlocked).toBe(true);
  });

  it('"hints": checks reveal parts of the answer, never all of it; only the puzzle opens it', () => {
    const { enc, id } = withPuzzle({ ...knock, mode: 'hints' });
    let s = startSession(enc, eg);
    s = act(enc, s, { type: 'hack', nodeId: id, check: total(30) });
    let pv = buildView(enc, s, eg).nodes.find((n) => n.id === id)!.puzzle!;
    expect(pv.revealed).toEqual([3, null, null]);
    s = act(enc, s, { type: 'hack', nodeId: id, check: total(30) });
    pv = buildView(enc, s, eg).nodes.find((n) => n.id === id)!.puzzle!;
    expect(pv.revealed).toEqual([3, 5, null]);
    expect(s.nodes[id]!.unlocked).toBe(false);
    // Out of hints: no more checks.
    expect(() => act(enc, s, { type: 'hack', nodeId: id, check: total(30) })).toThrow(/puzzle/);
    s = act(enc, s, { type: 'solvePuzzle', nodeId: id, answer: [3, 5, 2] });
    expect(s.nodes[id]!.unlocked).toBe(true);
  });

  it('a failed check still fails as usual', () => {
    const { enc, id } = withPuzzle(knock);
    const s = act(enc, startSession(enc, eg), { type: 'hack', nodeId: id, check: total(1) });
    expect(s.failures).toBe(1);
    expect(s.nodes[id]!.checkPassed).toBeFalsy();
  });

  it('a wrong answer is a failure and counts toward the threshold', () => {
    const { enc, id } = withPuzzle({ kind: 'firewall', mode: 'or', clue: '', rules: ['SSH', 'DNS'] });
    const s = act(enc, startSession(enc, eg), { type: 'solvePuzzle', nodeId: id, answer: ['SSH', 'TLS'] });
    expect(s.failures).toBe(1);
    expect(s.nodes[id]!.puzzleTries).toBe(1);
    expect(events(s)).toContain('puzzle-wrong');
    expect(act(enc, s, { type: 'solvePuzzle', nodeId: id, answer: ['ssh', 'dns'] }).nodes[id]!.unlocked).toBe(true);
  });

  it('a bad packet route lashes back for CP damage', () => {
    const { enc, id } = withPuzzle({ kind: 'routing', mode: 'or', clue: '', sequence: [0, 1, 2] });
    const s0 = startSession(enc, eg);
    const s = act(enc, s0, { type: 'solvePuzzle', nodeId: id, answer: [0, 4, 8] });
    expect(events(s)).toContain('puzzle-backlash');
    expect(s.hackers.h1!.cp).toBeLessThan(s0.hackers.h1!.cp);
  });

  it('a tripped IDS sets off countermeasures that only fire on bad failures', () => {
    const { enc, ids } = sampleNetwork();
    let e: Encounter = { ...enc, nodes: enc.nodes.map((n) => (n.id === ids.dir ? { ...n, puzzle: { kind: 'ids', mode: 'or', clue: '', sequence: [2, 4, 1] } as Puzzle } : n)) };
    const alarm = { ...enc.nodes[1]!, id: 'al1', type: 'alarm' as const, name: 'Siren', parentId: ids.entry!, trigger: 'fail5' as const, armed: true, guards: [ids.dir!], variant: 'siren', locked: true };
    e = { ...e, nodes: [...e.nodes, alarm] };
    const s = act(e, startSession(e, eg), { type: 'solvePuzzle', nodeId: ids.dir!, answer: [2, 4, 2] });
    expect(s.nodes.al1!.fired).toBe(true);
    expect(s.log.some((l) => /IDS TRIPPED/.test(l.text))).toBe(true);
    // A wrong firewall answer is quieter: fail5 traps stay put.
    const e2: Encounter = { ...e, nodes: e.nodes.map((n) => (n.id === ids.dir ? { ...n, puzzle: { kind: 'firewall', mode: 'or', clue: '', rules: ['SSH'] } as Puzzle } : n)) };
    expect(act(e2, startSession(e2, eg), { type: 'solvePuzzle', nodeId: ids.dir!, answer: ['TLS'] }).nodes.al1!.fired).toBeFalsy();
  });

  it('sweep, packet and IDS puzzles check their shape', () => {
    expect(puzzleProblems({ kind: 'sweep', mode: 'and', clue: '', sequence: [5, 5] })).not.toEqual([]);
    expect(puzzleProblems({ kind: 'sweep', mode: 'and', clue: '', sequence: [5, 39, 5] })).toEqual([]);
    expect(puzzleProblems({ kind: 'packet', mode: 'and', clue: '', sequence: [0, 0, 0] })).not.toEqual([]);
    expect(puzzleProblems({ kind: 'packet', mode: 'and', clue: '', sequence: [0, 3, 1] })).toEqual([]);
    expect(puzzleProblems({ kind: 'ids', mode: 'and', clue: '', sequence: [0, 3] })).not.toEqual([]);
    expect(checkAnswer({ kind: 'ids', mode: 'and', clue: '', sequence: [1, 5] }, [1, 5])).toBe(true);
  });

  it('passwords and root still open a node with a waiting puzzle', () => {
    const { enc, id } = withPuzzle(knock);
    const e: Encounter = { ...enc, nodes: enc.nodes.map((n) => (n.id === id ? { ...n, password: 'swordfish' } : n)) };
    let s = act(e, startSession(e, eg), { type: 'hack', nodeId: id, check: total(30) });
    s = act(e, s, { type: 'password', nodeId: id, text: 'swordfish' });
    expect(s.nodes[id]!.unlocked).toBe(true);
  });

  it('hackers cannot solve puzzles on nodes they have not found', () => {
    const { enc, ids } = sampleNetwork();
    const e: Encounter = { ...enc, nodes: enc.nodes.map((n) => (n.id === ids.secret ? { ...n, puzzle: { ...knock, mode: 'or' } } : n)) };
    expect(() => act(e, startSession(e, eg), { type: 'solvePuzzle', nodeId: ids.secret!, answer: [3, 5, 2] })).toThrow(/No such node/);
  });

  it('a puzzle attempt uses the turn under one check per round', () => {
    const { enc, id } = withPuzzle({ ...knock, mode: 'or' });
    const s = act(enc, startSession(enc, eg), { type: 'solvePuzzle', nodeId: id, answer: [1, 2, 3] }, { oneCheckPerRound: true });
    expect(() => act(enc, s, { type: 'solvePuzzle', nodeId: id, answer: [3, 5, 2] }, { oneCheckPerRound: true })).toThrow(/this round/);
  });

  it('players never see the answer; the GM does', () => {
    const { enc, id } = withPuzzle({ kind: 'passphrase', mode: 'hints', clue: 'riddle', answer: 'starlight' });
    const s = startSession(enc, eg);
    const player = buildView(enc, s, eg);
    expect(JSON.stringify(player)).not.toMatch(/starlight|"answer"/i);
    expect(player.nodes.find((n) => n.id === id)!.puzzle!.revealed.every((c) => c === null)).toBe(true);
    expect(buildView(enc, s, eg, { gm: true }).nodes.find((n) => n.id === id)!.gm!.puzzle!.answer).toBe('starlight');
  });

  it('passphrase hints spread letters and stop short of the word', () => {
    const p: Puzzle = { kind: 'passphrase', mode: 'hints', clue: '', answer: 'quasar' };
    expect(maxHints(p)).toBe(3);
    const pv = puzzleView(p, { hints: 9 });
    expect(pv.revealed.filter((c) => c !== null).length).toBe(3);
    expect(checkAnswer(p, ' Quasar! ')).toBe(true);
    expect(checkAnswer(p, ['q'])).toBe(false);
  });

  it('answers of the wrong shape are simply wrong', () => {
    expect(checkAnswer(knock, ['3', '5', '2'])).toBe(false);
    expect(checkAnswer(knock, { length: 3 })).toBe(false);
    expect(checkAnswer({ kind: 'passphrase', mode: 'or', clue: '', answer: '' }, '')).toBe(false);
  });

  it('makes valid random puzzles, a Caesar clue, and catches bad designs', () => {
    for (const k of ['portknock', 'rotors', 'passphrase', 'routing', 'firewall', 'sweep', 'packet', 'ids'] as const) expect(puzzleProblems(randomPuzzle(k, 'and', seededRng(7)))).toEqual([]);
    expect(caesar('Abc xyz', 3)).toBe('Def abc');
    expect(cipherClue('esper', 1)).toContain('FTQFS');
    expect(puzzleProblems({ kind: 'routing', mode: 'and', clue: '', sequence: [0, 8, 4] })).not.toEqual([]);
    expect(puzzleProblems({ kind: 'portknock', mode: 'and', clue: '', sequence: [1, 1] })).not.toEqual([]);
    const { enc } = withPuzzle({ ...knock, sequence: [99] });
    expect(validateGraph(enc).join()).toContain('puzzle');
    const { enc: base } = sampleNetwork();
    const trap = { ...base.nodes[1]!, id: 'trap1', type: 'alarm' as const, puzzle: knock };
    expect(validateGraph({ ...base, nodes: [...base.nodes, trap] }).join()).toContain('countermeasure');
  });

  it('survives export and import', () => {
    const { enc, id } = withPuzzle({ kind: 'firewall', mode: 'hints', clue: 'handshake', rules: ['TLS', 'udp'] });
    const [back] = importFile(JSON.stringify(enc));
    expect(back!.nodes.find((n) => n.id === id)!.puzzle).toEqual({ kind: 'firewall', mode: 'hints', clue: 'handshake', rules: ['TLS', 'UDP'] });
  });
});
