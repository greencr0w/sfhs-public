import { describe, expect, it } from 'vitest';
import { addNode, applyAction, buildView, createEncounter, getNode, randomPuzzle, seededRng, startSession, tick } from '../src/engine';
import type { Action, CheckInput, Encounter, NetNode, Session } from '../src/engine';
import { eg } from './helpers';

/**
 * Stress test: thousands of random (and malformed) hacker actions on a network
 * that has one of everything. After every step, the player's copy of the game
 * must hold no secret it should not, and the session must still make sense.
 */

/** Small seeded PRNG (mulberry32) so a failure can be replayed. */
function prng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function bigNetwork(settings: Encounter['settings']) {
  let enc = createEncounter(eg, 'Stress');
  const ids: Record<string, string> = { entry: enc.nodes[0]!.id };
  let n = 0;
  const add = (key: string, type: NetNode['type'], parent: string, partial: Partial<NetNode> = {}) => {
    n++;
    const r = addNode(enc, type, { name: `NAME${n}X`, content: `CONTENT${n}X`, parentId: ids[parent], tier: 1 + (n % 5), ...partial });
    enc = r.encounter;
    ids[key] = r.node.id;
  };
  add('dir', 'directory', 'entry', { password: 'PASSWORDAX' });
  add('fw', 'firewall', 'entry');
  add('d1', 'data', 'dir', { puzzle: { kind: 'passphrase', mode: 'hints', clue: 'CLUE1X', answer: 'PUZZLEWORDX' } });
  add('d2', 'data', 'dir', { hidden: true });
  add('d3', 'data', 'fw', { locked: false });
  add('ctl', 'control', 'fw', { locked: false });
  add('sec', 'security', 'entry', { puzzle: { kind: 'firewall', mode: 'and', clue: 'CLUE2X', rules: ['ICMP', 'FTP'] } });
  add('vault', 'data', 'dir', { puzzle: { kind: 'routing', mode: 'or', clue: 'CLUE3X', sequence: [0, 4, 8] } });
  add('knock', 'data', 'fw', { puzzle: { kind: 'portknock', mode: 'and', clue: 'CLUE4X', sequence: [11, 0, 5] } });
  add('ids', 'control', 'sec', { puzzle: { kind: 'ids', mode: 'hints', clue: 'CLUE5X', sequence: [2, 5, 1] } });
  add('mem', 'data', 'sec', { membersOnly: true, locked: false });
  add('root', 'root', 'fw', { password: 'PASSWORDBX' });
  add('rev', 'reveal', 'dir');
  add('diag', 'diagnose', 'entry', { hidden: true });
  add('srch', 'search', 'entry', { locked: false });
  add('alarm', 'alarm', 'dir', { variant: 'silent', trigger: 'fail' });
  add('siren', 'alarm', 'fw', { variant: 'siren', trigger: 'fail5' });
  add('fb', 'feedback', 'dir');
  add('shock', 'shockgrid', 'fw');
  add('lock', 'lockout', 'entry', { trigger: 'threshold' });
  add('wipe', 'wipe', 'dir', { trigger: 'fail' });
  add('trace', 'trace', 'fw', { trigger: 'fail', variant: 'located' });
  add('threat', 'threat', 'dir', { trigger: 'fail' });
  // Techno-arcana wards: a barrier seal, a trigger and an illusion. Names are secret until identified.
  add('wseal', 'data', 'fw', { ward: { kind: 'seal', power: 'negation-lattice', name: 'SPELLWORD1Q', level: 6, dc: 15, barrier: true, password: 'PASSWORDCX' } });
  add('wglyph', 'data', 'dir', { ward: { kind: 'glyph', power: 'programmed-trigger', name: 'SPELLWORD2Q', level: 3, dc: 14, effect: 'damage', damage: '5d8', damageType: 'lightning', save: 'Dexterity' } });
  add('wveil', 'data', 'fw', { ward: { kind: 'veil', power: 'illusory-design', name: 'SPELLWORD3Q', level: 3, dc: 14 } });
  // A Fake Shell guarding the payroll file, with no text of its own.
  add('pay', 'data', 'fw');
  add('mx', 'data', 'dir', { puzzle: { ...randomPuzzle('matrix', 'edge', seededRng(9)), clue: 'CLUE6X' } });
  add('tr', 'data', 'fw', { puzzle: { kind: 'trace', mode: 'edge', clue: 'CLUE7X', lanes: 5, cols: 8, start: 1, seed: 7, reroute: 10 } });
  add('shell', 'fake-shell', 'fw', { guards: [], content: '' });
  enc = {
    ...enc,
    failureThreshold: 6,
    settings: { ...enc.settings, ...settings },
    objectives: [
      { id: 'o1', kind: 'open', nodeId: ids.d2!, hidden: true, rewards: [{ kind: 'loot', text: 'REWARDONEX' }] },
      { id: 'o2', kind: 'control', nodeId: ids.ctl!, label: 'Operate the control' },
    ],
    payload: 'PAYLOADSECRETX',
    heatLimit: 9,
    sweepRounds: 3,
    timingBar: true,
    complications: { every: 1 },
    rival: { name: 'RIVALX', bonus: 4, targetId: ids.pay },
  };
  enc.nodes = enc.nodes.map((x) => (x.id === ids.shell ? { ...x, guards: [ids.pay!] } : x));
  return { enc, ids };
}

const pick = <T,>(r: () => number, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]!;

function randomAction(r: () => number, enc: Encounter, s: Session): Action {
  // Mostly what the player can see (like a real client), sometimes anything at all.
  const seen = enc.nodes.filter((n) => s.nodes[n.id]?.discovered);
  const node = () => {
    const x = r();
    if (x < 0.05) return pick(r, ['__proto__', 'nope', '', 7 as unknown as string]);
    return (x < 0.8 && seen.length ? pick(r, seen) : pick(r, enc.nodes)).id;
  };
  const check = () =>
    r() < 0.05
      ? (pick(r, [null, {}, { total: NaN }, { total: '20' }, { total: 1e308, mode: 'advantage' }]) as never)
      : ({
          total: Math.floor(r() * 45) - 2,
          mode: pick(r, ['normal', 'advantage', 'disadvantage', 'cheat'] as const),
          bonus: Math.floor(r() * 80) - 20,
          modifiers: r() < 0.3 ? [pick(r, ['credentials', 'port', 'rushing', 'x']), 'credentials', 'credentials'] : undefined,
          approach: pick(r, ['hack', 'deceive', 'process', 'bogus'] as const),
          actor: pick(r, ['h1', 'h2', 'h3']),
          request: r() < 0.3,
        } as unknown as CheckInput);
  const kinds: (() => Action)[] = [
    // Hacks stay the bulk of the mix as other actions are added, so traps still fire often.
    () => ({ type: 'hack', nodeId: node(), check: check() }),
    () => ({ type: 'hack', nodeId: node(), check: check() }),
    () => ({ type: 'hack', nodeId: node(), check: check() }),
    () => ({ type: 'hack', nodeId: node(), check: check() }),
    () => ({ type: 'password', nodeId: node(), text: pick(r, ['passworda', 'PASSWORDBX ', 'guess', '']) }),
    () => ({ type: 'rootOpen', nodeId: node() }),
    () => ({
      type: 'solvePuzzle',
      nodeId: node(),
      answer: pick(r, ['PUZZLEWORDX', 'puzzle word x', 'nope', ['ICMP', 'FTP'], ['icmp', 'ftp'], ['SSH', 'FTP'], [0, 4, 8], [0, 1, 2], [11, 0, 5], [11, '0', 5], [2, 5, 1], null, { length: 3 }, 'x'.repeat(500)] as unknown[]),
    }),
    () => ({ type: 'spotDecoy', nodeId: node(), check: check() }),
    () => ({ type: 'useControl', nodeId: node() }),
    () => ({ type: 'threat', nodeId: node(), act: pick(r, ['attack', 'evade', 'process', 'explode'] as never[]), check: check() }),
    () => ({ type: 'threatHelp', nodeId: node() }),
    () => ({ type: 'search', term: pick(r, ['name', 'NAME4', 'content', 'x', 'secret']) }),
    () => ({ type: 'lockoutBypass', check: check() }),
    () => ({ type: 'traceFight', check: check() }),
    () => ({ type: 'disconnect' }),
    () => ({ type: 'purgeCopy', nodeIds: [node(), node(), node()], check: check() }),
    () => ({ type: 'cleanse', check: check() }),
    () => ({ type: 'assist', check: check() }),
    () => ({ type: 'talentRestore', hackerId: pick(r, ['h1', 'h2']) }),
    () => ({ type: 'engineerBypass' }),
    () => ({ type: 'detectMagic' }),
    () => ({ type: 'knock', nodeId: node() }),
    () => ({ type: 'dispel', nodeId: node(), slot: pick(r, [3, 6, 9, 0, -4, NaN, '7' as unknown as number]), ...(r() < 0.5 ? { check: check() } : {}) }),
    () => ({ type: 'wardCheck', nodeId: node(), purpose: pick(r, ['find', 'identify', 'unravel', 'steal'] as never[]), check: check() }),
    () => ({ type: 'wardWord', nodeId: node(), text: pick(r, ['passwordcx', 'PASSWORDCX', 'guess', '']) }),
    () => ({ type: 'distract', check: check(), by: pick(r, ['Vex', '', 'x'.repeat(300), 7 as unknown as string]) }),
    () => ({ type: 'counterRival', check: check() }),
    () => ({ type: 'scout', check: check() }),
    () => ({ type: 'spendIntel', use: pick(r, ['reveal', 'prep', 'hint', 'edge', 'win'] as never[]), nodeId: node() }),
    () => ({ type: 'solvePuzzle', nodeId: node(), answer: pick(r, [[0, 5, 6], [1, 6], { exit: 2, epoch: 0 }, { exit: 1, epoch: 99 }, { exit: '1' }] as unknown[]) }),
    // Forbidden to hackers: must always be refused.
    () => pick(r, [{ type: 'gmSetRoot', root: true }, { type: 'gmUnlock', nodeId: node(), unlocked: true }, { type: 'reset' }, { type: 'nextRound' }, { type: 'gmComplete', complete: true }, { type: 'gmObjective', id: 'o1', done: true }, { type: 'gmHeat', heat: 0 }, { type: 'gmAlert', on: false }, { type: 'gmDrawComplication' }, { type: 'gmStartRun' }] as Action[]),
    () => ({ type: 'nope' }) as unknown as Action,
  ];
  return pick(r, kinds)();
}

function allNumbersFinite(v: unknown, path = 'session'): string | null {
  if (typeof v === 'number') return Number.isFinite(v) ? null : path;
  if (v && typeof v === 'object') {
    for (const [k, x] of Object.entries(v)) {
      const bad = allNumbersFinite(x, `${path}.${k}`);
      if (bad) return bad;
    }
  }
  return null;
}

/** Every rule a player's copy and the session must keep. Returns a problem, or null. */
function problems(enc: Encounter, s: Session, secretRolls: boolean): string | null {
  const { knownPasswords, ...view } = buildView(enc, s, eg, { gm: false, secretRolls });
  const json = JSON.stringify(view);
  if (json.includes('PASSWORD')) return 'a password reached the player';
  // Known passwords are ones the players typed and had accepted: each must be a real password on some node.
  for (const k of knownPasswords ?? [])
    if (!enc.nodes.some((n) => n.password?.trim().toLowerCase() === k.toLowerCase())) return `known password "${k}" was never accepted`;
  if (json.includes('PUZZLEWORD')) return 'a passphrase reached the player';
  for (const n of enc.nodes) {
    if (!n.ward) continue;
    const ws = s.nodes[n.id]?.ward ?? {};
    if (json.includes(n.ward.name) && !ws.identified && !ws.fired) return `${n.name}'s ward was named before it was identified`;
    if (!s.nodes[n.id]?.discovered && view.nodes.some((v) => v.id === n.id)) return `${n.name} is visible while undiscovered`;
  }
  if (/"(sequence|rules|answer)":/.test(json)) return 'a puzzle answer reached the player';
  for (const vn of view.nodes) {
    const p = vn.puzzle;
    if (!p) continue;
    const shown = p.revealed.filter((x) => x !== null && x !== ' ').length;
    if (!p.solved && shown > p.hints) return `${vn.name} shows more of its puzzle than its hints allow`;
    if (p.hints > p.maxHints || (p.maxHints > 0 && p.maxHints >= p.length)) return `${vn.name} could give the whole answer away by hints`;
  }
  if (json.includes('"gm":{')) return 'GM-only node info reached the player';
  if (!s.objectivesDone?.includes('o1') && (json.includes('REWARDONE') || view.objectives.some((o) => o.nodeId === enc.objectives![0]!.nodeId)))
    return 'a hidden goal or its reward reached the player before it was done';
  if (!s.complete && json.includes('PAYLOADSECRET')) return 'the payload reached the player before the run was complete';
  if (s.complete && !s.objectivesDone?.length && !s.reopened) return 'the run completed with no objective done';
  if ((s.heat ?? 0) < 0 || !Number.isInteger(s.heat ?? 0)) return 'bad heat';
  if (view.log.some((l) => l.gmOnly)) return 'a GM-only log line reached the player';
  if (!view.showDcs && /\bDC \d+\b/.test(view.log.filter((l) => /^(hack|process)-/.test(l.event)).map((l) => l.text).join('\n')))
    return 'a check line gave away a hidden DC';
  for (const n of enc.nodes) {
    const ns = s.nodes[n.id]!;
    const num = n.name.slice(4); // "NAME12X" -> "12X"
    if (!ns.discovered && json.includes(n.name)) return `the name of undiscovered ${n.name} (${n.type}) leaked`;
    const reallyOpen = ns.discovered && ns.unlocked && !ns.decoy && !ns.erased;
    if (!reallyOpen && !s.copied.includes(n.id) && json.includes(`CONTENT${num}`) && !(n.type === 'trace' && n.variant === 'custom'))
      return `the content of ${n.name} (${n.type}) leaked while it is not open`;
  }
  const bad = allNumbersFinite(s);
  if (bad) return `non-finite number at ${bad}`;
  if (s.failures < 0 || !Number.isInteger(s.failures)) return 'bad failure count';
  for (const h of Object.values(s.hackers)) if (h.cp < 0 || h.cp > h.maxCp) return `${h.name} has ${h.cp}/${h.maxCp} CP`;
  for (const t of Object.values(s.threats)) if (t.integrity < 0) return 'threat integrity below 0';
  if (new Set(s.copied).size !== s.copied.length) return 'a file was copied twice';
  if (s.copied.some((id) => getNode(enc, id)?.type !== 'data')) return 'a non-data node was copied';
  const rootNode = enc.nodes.find((x) => x.type === 'root')!;
  if (s.root && !s.nodes[rootNode.id]!.unlocked && !s.log.some((l) => l.event === 'rootOverkill')) return 'root access from nowhere';
  return null;
}

function run(seed: number, settings: Encounter['settings'], steps: number, secretRolls: boolean) {
  const r = prng(seed);
  const { enc } = bigNetwork(settings);
  let s = startSession(enc, eg);
  s = applyAction(enc, s, eg, { type: 'gmAddHacker', name: 'Two' }, { role: 'gm' });
  s = applyAction(enc, s, eg, { type: 'gmUpdateHacker', hackerId: 'h2', patch: { cls: 'cybermancer' } }, { role: 'gm' });
  let refused = 0;
  let now = 0;
  for (let i = 0; i < steps; i++) {
    now += Math.floor(r() * 4000);
    const actor = r() < 0.7 ? 'h1' : 'h2';
    const action = randomAction(r, enc, s);
    try {
      s = applyAction(enc, s, eg, action, { role: 'hacker', actor, rng: r, now, secretRolls });
    } catch (e) {
      if (!(e instanceof Error)) throw new Error(`step ${i}: threw a non-Error ${String(e)}`);
      if (e instanceof TypeError || e instanceof RangeError) throw new Error(`step ${i}: ${action.type} crashed: ${e.message}`);
      refused++;
    }
    // The GM keeps the game moving now and then.
    if (r() < 0.05) s = applyAction(enc, s, eg, { type: 'nextRound' }, { role: 'gm', rng: r, now });
    if (r() < 0.1) for (const id of Object.keys(s.hackers)) s = applyAction(enc, s, eg, { type: 'gmReconnect', hackerId: id }, { role: 'gm', now });
    s = tick(enc, s, eg, { now, rng: r });
    const p = problems(enc, s, secretRolls);
    if (p) throw new Error(`seed ${seed}, step ${i} (${JSON.stringify(action)} as ${actor}): ${p}`);
  }
  return { s, refused, accepted: steps - refused };
}

describe('stress: random and malformed hacker actions', () => {
  const variants: [string, Encounter['settings'], boolean][] = [
    ['plain rules, open rolls', {}, false],
    ['secret rolls', {}, true],
    ['Dynamic Hacking and class options', { dynamicHacking: true, classOptions: true }, false],
    ['real-time timers', { timeMode: 'seconds', traceSeconds: 20 }, true],
    ['no overkill root', { rootByOverkill: false }, false],
  ];
  for (const [name, settings, secret] of variants) {
    it(`never leaks secrets or breaks state: ${name}`, () => {
      let opened = 0;
      let fired = 0;
      let accepted = 0;
      for (let seed = 1; seed <= 40; seed++) {
        const res = run(seed * 7919 + name.length, settings, 250, secret);
        expect(res.refused).toBeGreaterThan(0);
        accepted += res.accepted;
        opened += Object.values(res.s.nodes).filter((n) => n.unlocked).length;
        fired += Object.values(res.s.nodes).filter((n) => n.fired).length;
      }
      // The run must really play the game, not just bounce off errors.
      expect(accepted).toBeGreaterThan(1000);
      expect(opened).toBeGreaterThan(200);
      expect(fired).toBeGreaterThan(40);
      // 10,000 steps each: about 2 s on a laptop, more in a Docker build on a shared CI runner.
    }, 30_000);
  }

  it('hackers can never use GM actions, however the message is dressed up', () => {
    const { enc, ids } = bigNetwork({});
    const s = startSession(enc, eg);
    const gmOnly: Action[] = [
      { type: 'gmSetRoot', root: true },
      { type: 'gmUnlock', nodeId: ids.root!, unlocked: true },
      { type: 'gmDiscover', nodeId: ids.d2!, discovered: true },
      { type: 'gmClearLockout' },
      { type: 'gmStopTrace' },
      { type: 'gmCancelPurge' },
      { type: 'gmRestoreData' },
      { type: 'gmReconnect', hackerId: 'h1' },
      { type: 'gmUpdateHacker', hackerId: 'h1', patch: { cp: 999 } },
      { type: 'pause', which: 'trace', paused: true },
      { type: 'nextRound' },
      { type: 'reset' },
      { type: 'gmNote', text: 'I win', gmOnly: false },
      { type: 'gmComplete', complete: true },
      { type: 'gmObjective', id: 'o1', done: true },
      { type: 'gmHeat', heat: 99 },
      { type: 'gmAlert', on: true },
      { type: 'pause', which: 'sweep', paused: true },
    ];
    for (const a of gmOnly) expect(() => applyAction(enc, s, eg, a, { role: 'hacker', actor: 'h1' }), a.type).toThrow(/Only the GM/);
  });
});
