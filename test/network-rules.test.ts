import { describe, expect, it } from 'vitest';
import {
  addNode,
  addRoute,
  applyAction,
  attemptBlock,
  buildView,
  createEncounter,
  deleteNode,
  exportEncounter,
  importFile,
  rivalPath,
  setRouteSecret,
  startSession,
  validateGraph,
} from '../src/engine';
import type { Action, Encounter, NetNode, Session } from '../src/engine';
import { eg, total } from './helpers';

const gm = (enc: Encounter, s: Session, a: Action) => applyAction(enc, s, eg, a, { role: 'gm', actor: 'h1', now: 1_000 });
const hacker = (enc: Encounter, s: Session, a: Action) => applyAction(enc, s, eg, a, { role: 'hacker', actor: 'h1', now: 1_000 });
const hack = (id: string, n: number): Action => ({ type: 'hack', nodeId: id, check: total(n) });

function build(specs: [key: string, type: NetNode['type'], parent: string | null, partial?: Partial<NetNode>][]) {
  let enc = createEncounter(eg, 'Rules');
  enc = { ...enc, settings: { rootByOverkill: false } };
  const ids: Record<string, string> = { entry: enc.nodes[0]!.id };
  for (const [key, type, parent, partial = {}] of specs) {
    const r = addNode(enc, type, { name: key, tier: 1, ...partial, ...(parent ? { parentId: ids[parent] } : {}) });
    enc = r.encounter;
    ids[key] = r.node.id;
  }
  return { enc, ids };
}

describe('two keys (requires)', () => {
  it('a node needing two others opens only once both are open; root still opens it', () => {
    const { enc: base, ids } = build([
      ['badge', 'data', null],
      ['cams', 'control', null],
      ['vault', 'data', null],
    ]);
    const enc: Encounter = { ...base, nodes: base.nodes.map((n) => (n.id === ids.vault ? { ...n, requires: [ids.badge!, ids.cams!] } : n)) };
    expect(validateGraph(enc, eg)).toEqual([]);
    let s = startSession(enc, eg);
    expect(attemptBlock(enc, s, ids.vault!)).toBe('requires-open');
    expect(() => hacker(enc, s, hack(ids.vault!, 40))).toThrow();
    s = gm(enc, s, hack(ids.badge!, 40));
    expect(attemptBlock(enc, s, ids.vault!)).toBe('requires-open');
    const v = buildView(enc, s, eg);
    expect(v.nodes.find((n) => n.id === ids.vault)!.requires).toEqual([ids.badge, ids.cams]);
    s = gm(enc, s, hack(ids.cams!, 40));
    expect(attemptBlock(enc, s, ids.vault!)).toBeNull();
    // Deleting a key drops it from the list; a missing key is a validation problem.
    expect(deleteNode(enc, ids.cams!).nodes.find((n) => n.id === ids.vault)!.requires).toEqual([ids.badge]);
    const broken: Encounter = { ...enc, nodes: enc.nodes.map((n) => (n.id === ids.vault ? { ...n, requires: ['nope'] } : n)) };
    expect(validateGraph(broken, eg).join()).toMatch(/needs a missing node/);
  });
});

describe('re-securing on alert', () => {
  it('the sysadmin locks the last opened node with nodes behind it, cutting that route; the other route still works', () => {
    const { enc: base, ids } = build([
      ['fwA', 'firewall', null],
      ['fwB', 'firewall', null],
      ['svc', 'directory', 'fwA'],
      ['file', 'data', 'svc'],
    ]);
    let enc = addRoute(base, ids.svc!, ids.fwB!);
    enc = { ...enc, resecure: true, heatLimit: 5 };
    let s = startSession(enc, eg);
    s = gm(enc, s, hack(ids.fwB!, 40));
    s = gm(enc, s, hack(ids.fwA!, 40));
    s = gm(enc, s, hack(ids.svc!, 40));
    s = gm(enc, s, hack(ids.file!, 40)); // last opened, but nothing behind it
    s = gm(enc, s, { type: 'gmAlert', on: true });
    expect(s.nodes[ids.svc!]!.unlocked).toBe(false);
    expect(s.nodes[ids.file!]!.unlocked).toBe(true);
    expect(s.log.some((l) => l.event === 'resecure')).toBe(true);
    // svc is reachable again through either firewall.
    expect(attemptBlock(enc, s, ids.svc!)).toBeNull();
  });

  it('off by default, and nothing is re-secured with root access', () => {
    const { enc, ids } = build([['fwA', 'firewall', null], ['svc', 'directory', 'fwA']]);
    let s = startSession(enc, eg);
    s = gm(enc, s, hack(ids.fwA!, 40));
    s = gm(enc, s, { type: 'gmAlert', on: true });
    expect(s.nodes[ids.fwA!]!.unlocked).toBe(true);
    const on: Encounter = { ...enc, resecure: true };
    let r = startSession(on, eg);
    r = gm(on, r, hack(ids.fwA!, 40));
    r = gm(on, r, { type: 'gmSetRoot', root: true });
    r = gm(on, r, { type: 'gmAlert', on: true });
    expect(r.nodes[ids.fwA!]!.unlocked).toBe(true);
  });
});

describe('section lockout', () => {
  it('freezes only the nodes below its parent; a whole-terminal lockout freezes everything', () => {
    const { enc: base, ids } = build([
      ['lab', 'directory', null],
      ['lock', 'lockout', 'lab', { trigger: 'fail' }],
      ['labfile', 'data', 'lab'],
      ['staff', 'directory', null],
    ]);
    const enc: Encounter = { ...base, nodes: base.nodes.map((n) => (n.id === ids.lock ? { ...n, lockoutScope: 'section' as const } : n)) };
    let s = startSession(enc, eg);
    s = gm(enc, s, hack(ids.lab!, 40));
    s = gm(enc, s, hack(ids.labfile!, 1)); // fails: the lockout fires
    expect(s.lockout?.nodeId).toBe(ids.lock);
    expect(attemptBlock(enc, s, ids.labfile!)).toBe('locked-out');
    expect(attemptBlock(enc, s, ids.staff!)).toBeNull();
    expect(buildView(enc, s, eg).lockout!.section).toContain(ids.labfile);

    let w = startSession(base, eg);
    w = gm(base, w, hack(ids.lab!, 40));
    w = gm(base, w, hack(ids.labfile!, 1));
    expect(attemptBlock(base, w, ids.staff!)).toBe('locked-out');
  });
});

describe('controls that change the network', () => {
  it('open, switch off, reveal and lock other nodes', () => {
    const { enc: base, ids } = build([
      ['panel', 'control', null, { locked: false, visibleAtStart: true }],
      ['door', 'data', null],
      ['alarm', 'alarm', null],
      ['hidden', 'data', null, { hidden: true }],
      ['gate', 'firewall', null],
    ]);
    const enc: Encounter = {
      ...base,
      nodes: base.nodes.map((n) =>
        n.id === ids.panel
          ? {
              ...n,
              effects: [
                { kind: 'open' as const, nodeId: ids.door! },
                { kind: 'disarm' as const, nodeId: ids.alarm! },
                { kind: 'reveal' as const, nodeId: ids.hidden! },
                { kind: 'lock' as const, nodeId: ids.gate! },
              ],
            }
          : n,
      ),
    };
    expect(validateGraph(enc, eg)).toEqual([]);
    let s = startSession(enc, eg);
    s = gm(enc, s, hack(ids.gate!, 40));
    expect(s.nodes[ids.hidden!]!.discovered).toBe(false);
    s = hacker(enc, s, { type: 'useControl', nodeId: ids.panel! });
    expect(s.nodes[ids.door!]!.unlocked).toBe(true);
    expect(s.nodes[ids.alarm!]!.disarmed).toBe(true);
    expect(s.nodes[ids.hidden!]!.discovered).toBe(true);
    expect(s.nodes[ids.gate!]!.unlocked).toBe(false);
    expect(deleteNode(enc, ids.door!).nodes.find((n) => n.id === ids.panel)!.effects).toHaveLength(3);
  });
});

describe('shared passwords', () => {
  it('a password that worked is remembered for the players to try elsewhere', () => {
    const { enc, ids } = build([
      ['a', 'data', null, { password: 'Orchid' }],
      ['b', 'data', null, { password: 'orchid' }],
    ]);
    let s = startSession(enc, eg);
    expect(buildView(enc, s, eg).knownPasswords).toBeUndefined();
    s = hacker(enc, s, { type: 'password', nodeId: ids.a!, text: 'orchid ' });
    s = hacker(enc, s, { type: 'password', nodeId: ids.b!, text: 'wrong' });
    expect(buildView(enc, s, eg).knownPasswords).toEqual(['orchid']);
    s = hacker(enc, s, { type: 'password', nodeId: ids.b!, text: 'ORCHID' });
    expect(s.nodes[ids.b!]!.unlocked).toBe(true);
    expect(buildView(enc, s, eg).knownPasswords).toEqual(['orchid']);
  });
});

describe('secret back-door routes', () => {
  function net() {
    const { enc: base, ids } = build([
      ['front', 'firewall', null, { tier: 8 }],
      ['back', 'directory', null],
      ['core', 'directory', 'front'],
      ['reveal', 'reveal', null],
    ]);
    const enc = setRouteSecret(addRoute(base, ids.core!, ids.back!), ids.core!, ids.back!, true);
    return { enc, ids };
  }

  it("doesn't count or show until found; the GM can reveal it", () => {
    const { enc, ids } = net();
    expect(validateGraph(enc, eg)).toEqual([]);
    let s = startSession(enc, eg);
    s = gm(enc, s, hack(ids.back!, 40));
    expect(s.nodes[ids.core!]!.discovered).toBe(false);
    expect(attemptBlock(enc, s, ids.core!)).not.toBeNull();
    const gmView = buildView(enc, s, eg, { gm: true }).nodes.find((n) => n.id === ids.core)!;
    expect(gmView.gm!.secretRoutes).toEqual([{ parentId: ids.back, found: false }]);
    s = gm(enc, s, { type: 'gmRoute', nodeId: ids.core!, parentId: ids.back!, found: true });
    expect(s.nodes[ids.core!]!.discovered).toBe(true);
    expect(attemptBlock(enc, s, ids.core!)).toBeNull();
    expect(buildView(enc, s, eg).nodes.find((n) => n.id === ids.core)!.extraParentIds).toEqual([ids.back]);
  });

  it('a Reveal node finds secret routes; the rival ignores them; it saves and loads', () => {
    const { enc, ids } = net();
    let s = startSession(enc, eg);
    s = gm(enc, s, hack(ids.back!, 40));
    s = gm(enc, s, hack(ids.reveal!, 40));
    expect(s.routesFound).toContain(`${ids.back}>${ids.core}`);
    expect(s.nodes[ids.core!]!.discovered).toBe(true);
    expect(rivalPath({ ...enc, rival: { name: 'Nyx', bonus: 5, targetId: ids.core } })).toEqual([ids.entry, ids.front, ids.core]);
    const [loaded] = importFile(exportEncounter(enc));
    expect(loaded!.nodes.find((n) => n.id === ids.core)!.hiddenRoutes).toEqual([ids.back]);
  });
});
