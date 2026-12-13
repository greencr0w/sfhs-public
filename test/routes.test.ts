import { describe, expect, it } from 'vitest';
import {
  addNode,
  addRoute,
  applyAction,
  buildView,
  childrenOf,
  createEncounter,
  deleteNode,
  exportEncounter,
  guardedIds,
  importFile,
  makeMainRoute,
  parentsOf,
  pathOpen,
  removeRoute,
  rivalPath,
  setParent,
  startSession,
  validateGraph,
} from '../src/engine';
import type { Action, Encounter, NetNode, Session } from '../src/engine';
import { eg, total } from './helpers';

const gm = (enc: Encounter, s: Session, a: Action) => applyAction(enc, s, eg, a, { role: 'gm', actor: 'h1', now: 1_000 });
const hack = (id: string, n: number): Action => ({ type: 'hack', nodeId: id, check: total(n) });

/**
 * Entry
 *  ├─ hard (tier 4 firewall) ───────────┐
 *  └─ easy (tier 0 firewall)             │
 *      └─ relay (tier 0 directory)       │
 *          └─ svc (directory) ◄──────────┘   two routes in: hard (main) and relay
 *              └─ data
 */
function converging() {
  let enc = createEncounter(eg, 'Converging');
  const ids: Record<string, string> = { entry: enc.nodes[0]!.id };
  const add = (key: string, type: NetNode['type'], partial: Partial<NetNode>) => {
    const r = addNode(enc, type, partial);
    enc = r.encounter;
    ids[key] = r.node.id;
  };
  add('hard', 'firewall', { name: 'hard', tier: 4 });
  add('easy', 'firewall', { name: 'easy', tier: 0 });
  add('relay', 'directory', { name: 'relay', tier: 0, parentId: ids.easy });
  add('svc', 'directory', { name: 'svc', tier: 1, parentId: ids.hard });
  add('data', 'data', { name: 'data', tier: 1, parentId: ids.svc, content: 'payroll' });
  enc = addRoute(enc, ids.svc!, ids.relay!);
  return { enc, ids };
}

describe('converging routes (a node with more than one parent)', () => {
  it('editing: add, make main, remove; loops and duplicates are refused', () => {
    const { enc, ids } = converging();
    const svc = () => enc.nodes.find((n) => n.id === ids.svc)!;
    expect(parentsOf(svc())).toEqual([ids.hard, ids.relay]);
    expect(childrenOf(enc, ids.relay!).map((n) => n.id)).toEqual([ids.svc]);
    expect(validateGraph(enc, eg)).toEqual([]);

    expect(() => addRoute(enc, ids.svc!, ids.relay!)).toThrow(/already/);
    expect(() => addRoute(enc, ids.svc!, ids.data!)).toThrow(/loop/);
    expect(() => addRoute(enc, ids.relay!, ids.data!)).toThrow(/loop/); // data sits below relay through svc
    expect(() => addRoute(enc, ids.entry!, ids.hard!)).toThrow(/Entry/);

    const swapped = makeMainRoute(enc, ids.svc!, ids.relay!);
    expect(parentsOf(swapped.nodes.find((n) => n.id === ids.svc))).toEqual([ids.relay, ids.hard]);

    const one = removeRoute(enc, ids.svc!, ids.hard!);
    const n = one.nodes.find((x) => x.id === ids.svc)!;
    expect(n.parentId).toBe(ids.relay);
    expect(n.extraParentIds).toBeUndefined();
    expect(() => removeRoute(one, ids.svc!, ids.relay!)).toThrow(/at least one/);

    // Changing the main parent keeps the extra route; picking the extra route as main folds it in.
    const moved = setParent(enc, ids.svc!, ids.easy!);
    expect(parentsOf(moved.nodes.find((x) => x.id === ids.svc))).toEqual([ids.easy, ids.relay]);
    const folded = setParent(enc, ids.svc!, ids.relay!);
    expect(parentsOf(folded.nodes.find((x) => x.id === ids.svc))).toEqual([ids.relay]);
  });

  it('deleting a parent keeps the other route; a node left with none goes to Entry', () => {
    const { enc, ids } = converging();
    const a = deleteNode(enc, ids.hard!);
    expect(parentsOf(a.nodes.find((n) => n.id === ids.svc))).toEqual([ids.relay]);
    expect(validateGraph(a, eg)).toEqual([]);
    const b = deleteNode(enc, ids.relay!);
    expect(parentsOf(b.nodes.find((n) => n.id === ids.svc))).toEqual([ids.hard]);
    const c = deleteNode(deleteNode(enc, ids.relay!), ids.hard!);
    expect(parentsOf(c.nodes.find((n) => n.id === ids.svc))).toEqual([ids.entry]);
  });

  it('validation catches missing routes and loops in a hand-edited file', () => {
    const { enc, ids } = converging();
    const missing: Encounter = { ...enc, nodes: enc.nodes.map((n) => (n.id === ids.svc ? { ...n, extraParentIds: ['nope'] } : n)) };
    expect(validateGraph(missing, eg).join()).toMatch(/missing parent/);
    const loop: Encounter = { ...enc, nodes: enc.nodes.map((n) => (n.id === ids.relay ? { ...n, extraParentIds: [ids.data!] } : n)) };
    expect(validateGraph(loop, eg).join()).toMatch(/loop/);
  });

  it('either route reaches the node: the short hard route', () => {
    const { enc, ids } = converging();
    let s = startSession(enc, eg);
    expect(pathOpen(enc, s, ids.svc!)).toBe(false);
    s = gm(enc, s, hack(ids.hard!, 40));
    expect(pathOpen(enc, s, ids.svc!)).toBe(true);
    const v = buildView(enc, s, eg);
    expect(v.nodes.find((n) => n.id === ids.svc)?.hackable).toBe(true);
    // The other route is still unknown to players, so the view shows only the route they can see.
    expect(v.nodes.find((n) => n.id === ids.svc)?.extraParentIds).toBeUndefined();
    s = gm(enc, s, hack(ids.svc!, 40));
    s = gm(enc, s, hack(ids.data!, 40));
    expect(s.nodes[ids.data!]!.unlocked).toBe(true);
  });

  it('either route reaches the node: the long easy route, with both traces drawn once both are seen', () => {
    const { enc, ids } = converging();
    let s = startSession(enc, eg);
    s = gm(enc, s, hack(ids.easy!, 40));
    expect(pathOpen(enc, s, ids.svc!)).toBe(false); // relay still locked
    s = gm(enc, s, hack(ids.relay!, 40));
    expect(s.nodes[ids.svc!]!.discovered).toBe(true);
    expect(pathOpen(enc, s, ids.svc!)).toBe(true);
    s = gm(enc, s, hack(ids.svc!, 40));
    expect(s.nodes[ids.data!]!.discovered).toBe(true);
    // Hard firewall is seen (Entry is open) but still locked: the player view has both routes.
    const svc = buildView(enc, s, eg).nodes.find((n) => n.id === ids.svc)!;
    expect(svc.parentId).toBe(ids.hard);
    expect(svc.extraParentIds).toEqual([ids.relay]);
    expect(s.nodes[ids.hard!]!.unlocked).toBe(false);
  });

  it('countermeasures with no guard list guard every parent and the nodes beside them', () => {
    const { enc: base, ids } = converging();
    const r = addNode(base, 'alarm', { name: 'tripwire', parentId: ids.relay });
    const enc = addRoute(r.encounter, r.node.id, ids.hard!);
    const trap = enc.nodes.find((n) => n.id === r.node.id)!;
    expect(new Set(guardedIds(enc, trap))).toEqual(new Set([ids.relay, ids.hard, ids.svc]));
  });

  it('the rival takes the route with fewest nodes', () => {
    const { enc, ids } = converging();
    expect(rivalPath({ ...enc, rival: { name: 'Nyx', bonus: 5, targetId: ids.data } })).toEqual([ids.entry, ids.hard, ids.svc, ids.data]);
  });

  it('saves and loads the extra routes; old files with one parent load unchanged', () => {
    const { enc, ids } = converging();
    const [loaded] = importFile(exportEncounter(enc));
    expect(parentsOf(loaded!.nodes.find((n) => n.id === ids.svc))).toEqual([ids.hard, ids.relay]);
    expect(loaded!.nodes.find((n) => n.id === ids.data)!.extraParentIds).toBeUndefined();
  });
});
