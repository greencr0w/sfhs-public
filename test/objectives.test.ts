import { describe, expect, it } from 'vitest';
import { addNode, applyAction, buildView, deleteNode, importFile, startSession, tick } from '../src/engine';
import type { Action, Encounter, NetNode, Session } from '../src/engine';
import { eg, sampleNetwork, total } from './helpers';

const gm = (enc: Encounter, s: Session, a: Action, now = 1_000) => applyAction(enc, s, eg, a, { role: 'gm', actor: 'h1', now });
const hack = (id: string, n: number): Action => ({ type: 'hack', nodeId: id, check: total(n) });

function withNodes(enc: Encounter, ...extra: [string, NetNode['type'], Partial<NetNode>][]) {
  const ids: Record<string, string> = {};
  for (const [key, type, partial] of extra) {
    const r = addNode(enc, type, partial);
    enc = r.encounter;
    ids[key] = r.node.id;
  }
  return { enc, ids };
}

describe('objectives and the victory signal', () => {
  it('with no objectives set, root access completes the run', () => {
    const { enc } = sampleNetwork();
    let s = startSession(enc, eg);
    expect(buildView(enc, s, eg).objectives).toEqual([{ id: 'root', label: 'Gain root access', done: false }]);
    s = gm(enc, s, { type: 'gmSetRoot', root: true });
    const v = buildView(enc, s, eg);
    expect(v.complete).not.toBeNull();
    expect(v.objectives[0]!.done).toBe(true);
    expect(s.log.at(-1)!.event).toBe('objective-complete');
  });

  it('ticks objectives as they are met and completes when all are done', () => {
    const base = sampleNetwork();
    const { enc: e2, ids } = withNodes(base.enc, ['door', 'control', { name: 'Vault door', tier: 1, parentId: base.ids.dir }]);
    const enc: Encounter = {
      ...e2,
      objectives: [
        { id: 'o1', kind: 'open', nodeId: base.ids.file },
        { id: 'o2', kind: 'control', nodeId: ids.door },
      ],
      payload: 'The vault opens: 40,000 credits.',
    };
    let s = startSession(enc, eg);
    expect(buildView(enc, s, eg).payload).toBeUndefined();
    expect(buildView(enc, s, eg, { gm: true }).payload).toContain('40,000');
    s = gm(enc, s, hack(base.ids.dir!, 30));
    s = gm(enc, s, hack(base.ids.file!, 30));
    let v = buildView(enc, s, eg);
    expect(v.objectives.map((o) => o.done)).toEqual([true, false]);
    expect(v.objectives[0]!.label).toBe('Break into file');
    expect(v.complete).toBeNull();
    s = gm(enc, s, hack(ids.door!, 30));
    s = gm(enc, s, { type: 'useControl', nodeId: ids.door! });
    v = buildView(enc, s, eg);
    expect(v.complete).not.toBeNull();
    expect(v.payload).toContain('40,000');
  });

  it('"any" mode completes on the first objective; objectives stay done if the node is locked again', () => {
    const { enc: base, ids } = sampleNetwork();
    const enc: Encounter = { ...base, objectiveMode: 'any', objectives: [{ id: 'a', kind: 'open', nodeId: ids.dir }, { id: 'b', kind: 'root' }] };
    let s = startSession(enc, eg);
    s = gm(enc, s, hack(ids.dir!, 30));
    expect(s.complete).toBeTruthy();
    s = gm(enc, s, { type: 'gmUnlock', nodeId: ids.dir!, unlocked: false });
    expect(s.objectivesDone).toContain('a');
    expect(s.complete).toBeTruthy();
  });

  it('hidden objectives read ??? for players until done', () => {
    const { enc: base, ids } = sampleNetwork();
    const enc: Encounter = { ...base, objectives: [{ id: 'a', kind: 'open', nodeId: ids.deep, hidden: true }, { id: 'b', kind: 'gm', label: 'Plant the worm' }] };
    const s = startSession(enc, eg);
    const pv = buildView(enc, s, eg);
    expect(pv.objectives.map((o) => o.label)).toEqual(['???', 'Plant the worm']);
    expect(JSON.stringify(pv)).not.toContain('deep');
    const gv = buildView(enc, s, eg, { gm: true });
    expect(gv.objectives[0]).toMatchObject({ label: 'Break into deep', hidden: true });
    expect(gv.objectives[1]).toMatchObject({ manual: true });
  });

  it('GM-ticked objectives, and the GM can reopen a completed run', () => {
    const { enc: base } = sampleNetwork();
    const enc: Encounter = { ...base, objectives: [{ id: 'g', kind: 'gm', label: 'Get out alive' }] };
    let s = startSession(enc, eg);
    expect(() => applyAction(enc, s, eg, { type: 'gmObjective', id: 'g', done: true }, { role: 'hacker', actor: 'h1' })).toThrow();
    s = gm(enc, s, { type: 'gmObjective', id: 'g', done: true });
    expect(s.complete).toBeTruthy();
    s = gm(enc, s, { type: 'gmComplete', complete: false });
    expect(s.complete).toBeNull();
    // Still met, but reopened: the next action does not complete it again.
    s = gm(enc, s, { type: 'nextRound' });
    expect(s.complete).toBeNull();
    s = gm(enc, s, { type: 'gmComplete', complete: true });
    expect(s.complete).toBeTruthy();
  });

  it('jack out: the goal waits until every hacker has disconnected', () => {
    const { enc: base, ids } = sampleNetwork();
    const enc: Encounter = { ...base, requireJackOut: true, objectives: [{ id: 'a', kind: 'open', nodeId: ids.dir }] };
    let s = startSession(enc, eg);
    s = gm(enc, s, { type: 'gmAddHacker', name: 'Two' });
    s = gm(enc, s, hack(ids.dir!, 30));
    expect(buildView(enc, s, eg).awaitingJackOut).toBe(true);
    expect(s.complete).toBeFalsy();
    s = applyAction(enc, s, eg, { type: 'disconnect' }, { role: 'gm', actor: 'h1' });
    expect(s.complete).toBeFalsy();
    s = applyAction(enc, s, eg, { type: 'disconnect' }, { role: 'gm', actor: 'h2' });
    expect(s.complete).toBeTruthy();
    expect(buildView(enc, s, eg).awaitingJackOut).toBe(false);
  });

  it('deleting a node drops objectives aimed at it; import keeps and checks the goal fields', () => {
    const { enc: base, ids } = sampleNetwork();
    const enc: Encounter = {
      ...base,
      objectives: [{ id: 'a', kind: 'open', nodeId: ids.deep }, { id: 'b', kind: 'root' }],
      payload: 'loot',
      heatLimit: 6,
      sweepRounds: 5,
      sweepDc: 14,
      requireJackOut: true,
      objectiveMode: 'any',
    };
    expect(deleteNode(enc, ids.deep!).objectives).toEqual([{ id: 'b', kind: 'root' }]);
    const back = importFile(JSON.stringify(enc))[0]!;
    expect(back).toMatchObject({ payload: 'loot', heatLimit: 6, sweepRounds: 5, sweepDc: 14, requireJackOut: true, objectiveMode: 'any' });
    expect(back.objectives).toHaveLength(2);
    expect(() => importFile(JSON.stringify({ ...enc, objectives: [{ id: 'x', kind: 'win-instantly' }] }))).toThrow(/unknown kind/);
  });
});

describe('heat', () => {
  function heated(limit: number) {
    const base = sampleNetwork();
    const { enc: e2, ids } = withNodes(
      base.enc,
      ['alarm', 'alarm', { name: 'Klaxon', variant: 'siren', parentId: base.ids.fw, trigger: 'manual' }],
      ['trace', 'trace', { name: 'Tracer', parentId: base.ids.fw, trigger: 'manual' }],
    );
    return { enc: { ...e2, heatLimit: limit, failureThreshold: 99 } as Encounter, ids: { ...base.ids, ...ids } };
  }

  it('failures build heat; a bad miss counts double; at the limit alarms and traces fire once', () => {
    const { enc, ids } = heated(4);
    let s = startSession(enc, eg);
    s = gm(enc, s, hack(ids.dir!, 10)); // DC 15ish: miss by 5 or less -> 1
    expect(s.heat).toBe(1);
    s = gm(enc, s, hack(ids.dir!, 1)); // miss by 5+ -> 2
    expect(s.heat).toBe(3);
    expect(s.alert).toBeFalsy();
    s = gm(enc, s, hack(ids.dir!, 10));
    expect(s.alert?.cause).toBe('heat');
    expect(s.trace).not.toBeNull();
    expect(s.nodes[ids.alarm!]!.fired).toBe(true);
    expect(s.log.some((l) => l.event === 'network-alert')).toBe(true);
    const v = buildView(enc, s, eg);
    expect(v.heat).toEqual({ value: 4, limit: 4 });
    // No more heat once on alert.
    s = gm(enc, s, hack(ids.dir!, 1));
    expect(s.heat).toBe(4);
  });

  it('off by default; with root access nothing fires; GM can stand the network down', () => {
    const { enc: base, ids } = heated(2);
    const off: Encounter = { ...base, heatLimit: undefined };
    let s = startSession(off, eg);
    s = gm(off, s, hack(ids.dir!, 1));
    expect(s.heat ?? 0).toBe(0);
    expect(buildView(off, s, eg).heat).toBeNull();

    s = startSession(base, eg);
    s = gm(base, s, { type: 'gmSetRoot', root: true });
    s = gm(base, s, { type: 'gmHeat', heat: 5 });
    expect(s.alert).toBeTruthy();
    expect(s.trace).toBeNull();
    s = gm(base, s, { type: 'gmAlert', on: false });
    expect(s.alert).toBeNull();
    expect(s.heat).toBe(0);
  });
});

describe('sysadmin sweep', () => {
  function swept(rounds: number) {
    const base = sampleNetwork();
    const { enc: e2, ids } = withNodes(base.enc, ['trace', 'trace', { name: 'Tracer', parentId: base.ids.fw, trigger: 'manual' }]);
    return { enc: { ...e2, sweepRounds: rounds, sweepDc: 12 } as Encounter, ids: { ...base.ids, ...ids } };
  }

  it('counts down from the start of the run and raises the alert', () => {
    const { enc } = swept(2);
    let s = startSession(enc, eg);
    expect(buildView(enc, s, eg).sweep).toMatchObject({ remaining: 2, dc: 12, unit: 'rounds' });
    s = gm(enc, s, { type: 'nextRound' });
    expect(s.sweep?.remaining).toBe(1);
    s = gm(enc, s, { type: 'nextRound' });
    expect(s.sweep).toBeNull();
    expect(s.alert?.cause).toBe('sweep');
    expect(s.trace).not.toBeNull();
  });

  it('distractions: success +2 rounds and DC +1; bad failure -1; spectators may distract, credited by name', () => {
    const { enc } = swept(3);
    let s = startSession(enc, eg);
    s = applyAction(enc, s, eg, { type: 'distract', check: total(12), by: 'Vex' }, { role: 'spectator' });
    expect(s.sweep).toMatchObject({ remaining: 5, distractions: 1 });
    expect(s.log.at(-1)!.text).toContain('Vex');
    expect(buildView(enc, s, eg).sweep!.dc).toBe(13);
    s = applyAction(enc, s, eg, { type: 'distract', check: total(1) }, { role: 'hacker', actor: 'h1' });
    expect(s.sweep!.remaining).toBe(4);
    expect(s.log.at(-1)!.text).toContain('Hacker');
    // Spectators still can't do anything else.
    expect(() => applyAction(enc, s, eg, { type: 'nextRound' }, { role: 'spectator' })).toThrow();
  });

  it('real-time mode: the sweep fires on tick', () => {
    const { enc: base } = swept(2);
    const enc: Encounter = { ...base, settings: { ...base.settings, timeMode: 'seconds' } };
    const t0 = new Date(0);
    let s = startSession(enc, eg, t0);
    expect(s.sweep!.unit).toBe('seconds');
    const later = s.sweep!.endsAt! + 1;
    s = applyAction(enc, s, eg, { type: 'nextRound' }, { role: 'gm', now: 5 });
    expect(s.alert).toBeFalsy();
    s = tick(enc, s, eg, { now: later });
    expect(s.alert?.cause).toBe('sweep');
  });

  it('completing the run stops the trace and the sweep', () => {
    const { enc } = swept(5);
    let s = startSession(enc, eg);
    s = gm(enc, s, { type: 'gmSetRoot', root: true });
    expect(s.complete).toBeTruthy();
    expect(s.sweep).toBeNull();
  });
});

describe('victory goals on nodes: reveal entries', () => {
  it('players get a goal\'s loot and lore only once it is done; hidden goals hide their node', () => {
    const { enc: base, ids } = sampleNetwork();
    const enc: Encounter = {
      ...base,
      objectives: [
        { id: 'a', kind: 'open', nodeId: ids.file, rewards: [{ kind: 'loot', title: 'Chip', text: 'LOOTX 500 credits' }, { kind: 'lore', text: 'LOREX the truth' }] },
        { id: 'b', kind: 'open', nodeId: ids.deep, hidden: true, rewards: [{ kind: 'intel', text: 'INTELX' }] },
      ],
    };
    let s = startSession(enc, eg);
    let json = JSON.stringify(buildView(enc, s, eg));
    for (const secret of ['LOOTX', 'LOREX', 'INTELX', ids.deep!]) expect(json).not.toContain(secret);
    expect(buildView(enc, s, eg).objectives[0]!.nodeId).toBe(ids.file);
    expect(JSON.stringify(buildView(enc, s, eg, { gm: true }))).toContain('INTELX');
    s = gm(enc, s, hack(ids.dir!, 30));
    s = gm(enc, s, hack(ids.file!, 30));
    const v = buildView(enc, s, eg);
    expect(v.objectives[0]!.rewards).toEqual([{ kind: 'loot', title: 'Chip', text: 'LOOTX 500 credits' }, { kind: 'lore', text: 'LOREX the truth' }]);
    json = JSON.stringify(v);
    expect(json).not.toContain('INTELX');
    expect(v.complete).toBeNull();
  });

  it('import keeps rewards (blank ones stay for the editor but never show) and defaults unknown kinds to note', () => {
    const { enc: base, ids } = sampleNetwork();
    const enc: Encounter = {
      ...base,
      objectives: [{ id: 'a', kind: 'open', nodeId: ids.dir, rewards: [{ kind: 'loot', text: 'x' }, { kind: 'lore', text: '  ' }, { kind: 'weird' as never, text: 'y' }] }],
    };
    const back = importFile(JSON.stringify(enc))[0]!;
    expect(back.objectives![0]!.rewards).toEqual([{ kind: 'loot', text: 'x' }, { kind: 'lore', text: '  ' }, { kind: 'note', text: 'y' }]);
    let s = startSession(back, eg);
    s = gm(back, s, hack(ids.dir!, 30));
    expect(buildView(back, s, eg).objectives[0]!.rewards).toEqual([{ kind: 'loot', text: 'x' }, { kind: 'note', text: 'y' }]);
  });
});
