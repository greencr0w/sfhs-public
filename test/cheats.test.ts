import { describe, expect, it } from 'vitest';
import { ActionError, addNode, applyAction, buildView, createEncounter, startSession } from '../src/engine';
import type { Action, ActionContext, CheckInput, Encounter, NetNode, Session } from '../src/engine';
import { starfinder1e } from '../src/rulesets/starfinder-1e';
import { eg, sampleNetwork, total } from './helpers';

/**
 * Cheat hunting: what a player could do with a modified client or a hand-written
 * WebSocket message. Every action here goes through applyAction as a hacker,
 * exactly as the server runs it.
 */

const hacker = (extra: Partial<ActionContext> = {}): ActionContext => ({ role: 'hacker', actor: 'h1', now: 0, ...extra });
const act = (enc: Encounter, s: Session, a: Action, ctx = hacker()) => applyAction(enc, s, eg, a, ctx);
const playerJson = (enc: Encounter, s: Session, secretRolls = false) => JSON.stringify(buildView(enc, s, eg, { gm: false, secretRolls }));

/** A small network with something hidden behind every door. */
function vault() {
  let enc = createEncounter(eg, 'Vault');
  const ids: Record<string, string> = { entry: enc.nodes[0]!.id };
  const add = (key: string, type: NetNode['type'], partial: Partial<NetNode> = {}) => {
    const r = addNode(enc, type, partial);
    enc = r.encounter;
    ids[key] = r.node.id;
  };
  add('door', 'directory', { name: 'Door', tier: 2, password: 'opensesame' });
  // Unlocked by default, but behind a locked directory: must not be usable from outside.
  add('turret', 'control', { name: 'TURRET-CTRL', parentId: ids.door, locked: false, content: 'TURRETS-OFFLINE' });
  add('payroll', 'data', { name: 'PAYROLL', parentId: ids.door, locked: false, content: 'PAYROLL-SECRET' });
  add('ghost', 'data', { name: 'GHOST-FILE', hidden: true, locked: false, content: 'GHOST-SECRET' });
  add('alarm', 'alarm', { name: 'QUIET-ALARM', variant: 'silent', tier: 4, guards: [] });
  add('trace', 'trace', { name: 'Tracer', tier: 1, trigger: 'manual' });
  add('wipe', 'wipe', { name: 'Wiper', tier: 1, trigger: 'manual' });
  return { enc, ids };
}

describe('players cannot reach what their screen does not show', () => {
  it('a control behind a locked node cannot be used, even though the control itself is unlocked', () => {
    const { enc, ids } = vault();
    const s = startSession(enc, eg);
    expect(() => act(enc, s, { type: 'useControl', nodeId: ids.turret! })).toThrow(/No such node/);
    // Even once it is found (say the GM shows it), it is out of reach until the door opens.
    const shown = applyAction(enc, s, eg, { type: 'gmDiscover', nodeId: ids.turret!, discovered: true }, { role: 'gm' });
    expect(() => act(enc, shown, { type: 'useControl', nodeId: ids.turret! })).toThrow(/cannot reach/);
    const open = act(enc, s, { type: 'password', nodeId: ids.door!, text: 'OPENSESAME ' });
    expect(playerJson(enc, act(enc, open, { type: 'useControl', nodeId: ids.turret! }))).toContain('TURRETS-OFFLINE');
  });

  it('scanning a hidden node for decoys does not leak its name', () => {
    const { enc, ids } = vault();
    const s = startSession(enc, eg);
    expect(() => act(enc, s, { type: 'spotDecoy', nodeId: ids.ghost!, check: total(30) })).toThrow(/No such node/);
    expect(playerJson(enc, s)).not.toContain('GHOST-FILE');
  });

  it('hidden and missing nodes give the same error, so ids cannot be probed', () => {
    const { enc, ids } = vault();
    const s = startSession(enc, eg);
    for (const type of ['hack', 'password', 'rootOpen', 'spotDecoy', 'useControl', 'threat', 'threatHelp'] as const) {
      const a = { type, nodeId: ids.ghost!, check: total(30), text: 'x', act: 'attack' } as unknown as Action;
      const b = { ...a, nodeId: 'n_doesnotexist' } as Action;
      const err = (x: Action) => {
        try {
          act(enc, s, x);
        } catch (e) {
          return (e as Error).message;
        }
        return 'no error';
      };
      expect(err(a)).toBe(err(b));
    }
  });

  it('the purge copy cannot grab files the hacker has not found', () => {
    const { enc, ids } = vault();
    let s = startSession(enc, eg);
    s = applyAction(enc, s, eg, { type: 'gmFire', nodeId: ids.wipe! }, { role: 'gm' });
    const after = act(enc, s, { type: 'purgeCopy', nodeIds: [ids.ghost!, ids.payroll!], check: total(40) });
    expect(after.copied).toEqual([]);
    expect(playerJson(enc, after)).not.toContain('GHOST-SECRET');
    expect(playerJson(enc, after)).not.toContain('PAYROLL-SECRET');
  });

  it('listing a file twice does not copy it twice', () => {
    const { enc, ids } = sampleNetwork();
    let s = startSession(enc, eg);
    const wipe = addNode(enc, 'wipe', { name: 'w', trigger: 'manual' });
    s = startSession(wipe.encounter, eg);
    s = applyAction(wipe.encounter, s, eg, { type: 'gmFire', nodeId: wipe.node.id }, { role: 'gm' });
    s = applyAction(wipe.encounter, s, eg, { type: 'gmUnlock', nodeId: ids.fw!, unlocked: true }, { role: 'gm' });
    const after = act(wipe.encounter, s, { type: 'purgeCopy', nodeIds: [ids.open!, ids.open!, ids.open!], check: total(40) });
    expect(after.copied).toEqual([ids.open]);
  });
});

describe('players cannot act while crashed or locked out', () => {
  const crashed = () => {
    const { enc, ids } = vault();
    let s = startSession(enc, eg);
    s = applyAction(enc, s, eg, { type: 'gmFire', nodeId: ids.trace! }, { role: 'gm' });
    s = applyAction(enc, s, eg, { type: 'gmFire', nodeId: ids.wipe! }, { role: 'gm' });
    s = applyAction(enc, s, eg, { type: 'gmSetRoot', root: true }, { role: 'gm' });
    s = applyAction(enc, s, eg, { type: 'gmAddHacker', name: 'Two' }, { role: 'gm' });
    // h1 disconnects to dodge the trace...
    s = act(enc, s, { type: 'disconnect' });
    expect(s.hackers.h1!.status).toBe('locked-out');
    // ...and the trace starts again.
    s = applyAction(enc, s, eg, { type: 'gmFire', nodeId: ids.trace! }, { role: 'gm' });
    return { enc, ids, s };
  };

  it('a locked-out hacker cannot disconnect again to wipe out a new trace for everyone', () => {
    const { enc, s } = crashed();
    expect(() => act(enc, s, { type: 'disconnect' })).toThrow(/not connected/);
    expect(s.trace).not.toBeNull();
  });

  it('a locked-out hacker cannot fight the trace, copy files, root-open, bypass or hack', () => {
    const { enc, ids, s } = crashed();
    const tries: Action[] = [
      { type: 'traceFight', check: total(40) },
      { type: 'purgeCopy', nodeIds: [], check: total(40) },
      { type: 'rootOpen', nodeId: ids.trace! },
      { type: 'lockoutBypass', check: total(40) },
      { type: 'hack', nodeId: ids.door!, check: total(40) },
      { type: 'password', nodeId: ids.door!, text: 'opensesame' },
      { type: 'search', term: 'ghost' },
    ];
    for (const a of tries) expect(() => act(enc, s, a)).toThrow(/not connected/);
    // The other hacker is still in and can act.
    expect(() => act(enc, s, { type: 'traceFight', check: total(40) }, hacker({ actor: 'h2' }))).not.toThrow();
  });
});

describe('dice and modifiers', () => {
  it('ticking the same situation modifier many times counts it once', () => {
    const { enc, ids } = sampleNetwork();
    const sf = { ...enc, ruleset: { id: starfinder1e.id, version: starfinder1e.version } };
    const s = startSession(sf, starfinder1e);
    const dcOf = (mods: string[]) => {
      const next = applyAction(sf, s, starfinder1e, { type: 'hack', nodeId: ids.dir!, check: { total: 0, mode: 'normal', modifiers: mods } }, hacker());
      return Number(/DC (\d+)/.exec(next.log.at(-1)!.text)![1]);
    };
    const once = dcOf(['credentials']);
    expect(dcOf(['credentials', 'credentials', 'credentials', 'credentials'])).toBe(once);
    expect(dcOf(['credentials', 'nonsense', 42 as unknown as string])).toBe(once);
  });

  it('secret rolls ignore the totals and dice a player sends', () => {
    const { enc, ids } = sampleNetwork();
    const s = startSession(enc, eg);
    const check = { total: 999, dice: [20, 20], mode: 'normal', bonus: 0 } as CheckInput;
    const next = act(enc, s, { type: 'hack', nodeId: ids.dir!, check }, hacker({ secretRolls: true, rng: () => 0 }));
    // A 1 on the d20 with +0 cannot open a tier 1 node.
    expect(next.nodes[ids.dir!]!.unlocked).toBe(false);
  });

  it('secret rolls cap a claimed bonus, so overkill cannot be bought with a huge bonus', () => {
    const { enc, ids } = sampleNetwork();
    const s = startSession(enc, eg);
    const next = act(enc, s, { type: 'hack', nodeId: ids.dir!, check: { total: 0, mode: 'normal', bonus: 1e9 } }, hacker({ secretRolls: true, rng: () => 0.99 }));
    expect(next.log.some((l) => /\b1000000020\b/.test(l.text))).toBe(false);
  });

  it('broken totals are refused', () => {
    const { enc, ids } = sampleNetwork();
    const s = startSession(enc, eg);
    for (const bad of [NaN, Infinity, -Infinity, '30', null, undefined, {}]) {
      expect(() => act(enc, s, { type: 'hack', nodeId: ids.dir!, check: { total: bad, mode: 'normal' } as unknown as CheckInput })).toThrow(ActionError);
    }
  });
});

describe('hidden information stays hidden', () => {
  it('a silent alarm costs no CP under Dynamic Hacking, so it stays silent', () => {
    const { enc, ids } = vault();
    const dyn = { ...enc, settings: { ...enc.settings, dynamicHacking: true } };
    dyn.nodes = dyn.nodes.map((n) => (n.id === ids.alarm ? { ...n, guards: [ids.door!], trigger: 'fail' as const } : n));
    const s = startSession(dyn, eg);
    const next = applyAction(dyn, s, eg, { type: 'hack', nodeId: ids.door!, check: total(0) }, hacker({ rng: () => 0.99 }));
    expect(next.nodes[ids.alarm!]!.fired).toBe(true);
    expect(next.hackers.h1!.cp).toBe(s.hackers.h1!.cp);
    expect(playerJson(dyn, next)).not.toContain('QUIET-ALARM');
  });

  it('with DCs hidden, a failed hack does not print the DC in the player log', () => {
    const { enc, ids } = sampleNetwork();
    const s = startSession(enc, eg);
    const next = act(enc, s, { type: 'hack', nodeId: ids.dir!, check: total(3) });
    expect(playerJson(enc, next)).not.toMatch(/DC \d/);
  });

  it('weird node ids do not touch object prototypes', () => {
    const { enc } = sampleNetwork();
    const s = startSession(enc, eg);
    for (const id of ['__proto__', 'constructor', 'toString', 'hasOwnProperty']) {
      for (const type of ['hack', 'password', 'useControl', 'spotDecoy', 'rootOpen'] as const) {
        expect(() => act(enc, s, { type, nodeId: id, check: total(40), text: 'x' } as unknown as Action)).toThrow();
      }
    }
    expect(({} as Record<string, unknown>).discovered).toBeUndefined();
  });

  it('a hacker cannot restore another hacker with a talent', () => {
    const { enc } = sampleNetwork();
    const opts = { ...enc, settings: { ...enc.settings, classOptions: true } };
    let s = startSession(opts, eg);
    s = applyAction(opts, s, eg, { type: 'gmAddHacker', name: 'Cyb' }, { role: 'gm' });
    s = applyAction(opts, s, eg, { type: 'gmUpdateHacker', hackerId: 'h2', patch: { cls: 'cybermancer', cp: 1 } }, { role: 'gm' });
    // h1 is not a cybermancer; naming h2 must not make h2 the one who acts.
    expect(() => act(opts, s, { type: 'talentRestore', hackerId: 'h2' })).toThrow(/Cybermancer/);
  });
});

describe('one check per round', () => {
  const limit = (extra: Partial<ActionContext> = {}) => hacker({ oneCheckPerRound: true, ...extra });

  it('a hacker cannot spam checks; the next round frees them', () => {
    const { enc, ids } = sampleNetwork();
    let s = startSession(enc, eg);
    s = act(enc, s, { type: 'hack', nodeId: ids.dir!, check: total(0) }, limit());
    expect(() => act(enc, s, { type: 'hack', nodeId: ids.dir!, check: total(30) }, limit())).toThrow(/next round/);
    expect(() => act(enc, s, { type: 'spotDecoy', nodeId: ids.entry!, check: total(30) }, limit())).toThrow(/next round/);
    // Another hacker still has their check.
    s = applyAction(enc, s, eg, { type: 'gmAddHacker', name: 'Two' }, { role: 'gm' });
    expect(() => act(enc, s, { type: 'hack', nodeId: ids.dir!, check: total(30) }, limit({ actor: 'h2' }))).not.toThrow();
    // The GM is never limited.
    expect(() => applyAction(enc, s, eg, { type: 'hack', nodeId: ids.dir!, check: total(30) }, { role: 'gm', actor: 'h1' })).not.toThrow();
    s = applyAction(enc, s, eg, { type: 'nextRound' }, { role: 'gm' });
    expect(act(enc, s, { type: 'hack', nodeId: ids.dir!, check: total(30) }, limit()).nodes[ids.dir!]!.unlocked).toBe(true);
  });

  it('passwords, search and disconnect stay free; a refused action does not use the check', () => {
    const { enc, ids } = vault();
    let s = startSession(enc, eg);
    expect(() => act(enc, s, { type: 'traceFight', check: total(30) }, limit())).toThrow(/No trace/);
    s = act(enc, s, { type: 'password', nodeId: ids.door!, text: 'wrong' }, limit());
    s = act(enc, s, { type: 'password', nodeId: ids.door!, text: 'opensesame' }, limit());
    s = act(enc, s, { type: 'useControl', nodeId: ids.turret! }, limit());
    s = applyAction(enc, s, eg, { type: 'gmFire', nodeId: ids.trace! }, { role: 'gm' });
    s = act(enc, s, { type: 'traceFight', check: total(30) }, limit());
    expect(() => act(enc, s, { type: 'traceFight', check: total(30) }, limit())).toThrow(/next round/);
    expect(act(enc, s, { type: 'disconnect' }, limit()).trace).toBeNull();
  });

  it("in real-time mode a round's worth of seconds frees the hacker", () => {
    const { enc, ids } = sampleNetwork();
    const rt = { ...enc, settings: { ...enc.settings, timeMode: 'seconds', realtimeRoundSeconds: 6 } };
    let s = startSession(rt, eg);
    s = act(rt, s, { type: 'hack', nodeId: ids.dir!, check: total(0) }, limit({ now: 1000 }));
    expect(() => act(rt, s, { type: 'hack', nodeId: ids.dir!, check: total(30) }, limit({ now: 4000 }))).toThrow(/Next check in 3 s/);
    expect(() => act(rt, s, { type: 'hack', nodeId: ids.dir!, check: total(30) }, limit({ now: 7000 }))).not.toThrow();
  });

  it('players see that their check is used', () => {
    const { enc, ids } = sampleNetwork();
    const s = act(enc, startSession(enc, eg), { type: 'hack', nodeId: ids.dir!, check: total(0) }, limit());
    const v = buildView(enc, s, eg, { gm: false, oneCheckPerRound: true });
    expect(v.oneCheckPerRound).toBe(true);
    expect(v.hackers[0]!.lastCheck?.round).toBe(v.round);
  });
});

describe('hidden DCs stay hidden in the log', () => {
  it('no player log line names a DC when DCs are hidden, whatever the event', () => {
    const { enc } = sampleNetwork();
    const s = startSession(enc, eg);
    s.log.push(
      { id: 901, at: '', kind: 'success', event: 'distract-success', text: 'Ann keeps the sysadmin busy. Sweep in 3 rounds. 14 vs DC 12.' },
      { id: 902, at: '', kind: 'warning', event: 'threatHostile', text: 'THREAT: Hound goes hostile (integrity 12, DC 18).' },
      { id: 903, at: '', kind: 'gm', event: 'rival-stuck', text: 'RIVAL: Vex fails to break dir (12 vs DC 15).' },
    );
    const hidden = buildView({ ...enc, showDcsToPlayers: false }, s, eg, { gm: false }).log.slice(-3).map((l) => l.text);
    expect(hidden).toEqual(['Ann keeps the sysadmin busy. Sweep in 3 rounds.', 'THREAT: Hound goes hostile (integrity 12).', 'RIVAL: Vex fails to break dir.']);
    const shown = buildView({ ...enc, showDcsToPlayers: true }, s, eg, { gm: false }).log.slice(-3).map((l) => l.text);
    expect(shown[0]).toMatch(/14 vs DC 12/);
    expect(buildView(enc, s, eg, { gm: true }).log.at(-2)!.text).toMatch(/DC 18/);
  });
});
