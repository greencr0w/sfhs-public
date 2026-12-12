import { describe, expect, it } from 'vitest';
import { addNode, applyAction, arcanaOf, buildView, createEncounter, exportEncounter, importFile, playerView, seededRng, startSession, wardFromPreset } from '../src/engine';
import type { Action, Encounter, NetNode, Session, Ward } from '../src/engine';
import { esperGenesis as rs } from '../src/rulesets/esper-genesis';
import { starfinder1e } from '../src/rulesets/starfinder-1e';

const gm = { role: 'gm' as const, rng: seededRng(7) };
const ck = (total: number, modifiers?: string[]) => ({ total, mode: 'normal' as const, actor: 'h1', ...(modifiers ? { modifiers } : {}) });
const hack = (nodeId: string, total: number): Action => ({ type: 'hack', nodeId, check: ck(total) });
const act = (enc: Encounter, s: Session, a: Action) => applyAction(enc, s, rs, a, gm);
const events = (s: Session) => s.log.map((l) => l.event);
const preset = (id: string, dc = 15): Ward => wardFromPreset(arcanaOf(rs).presets.find((p) => p.power === id)!, dc);

function net(ward: Ward, extra: Partial<NetNode> = {}, settings: Encounter['settings'] = {}) {
  let enc = createEncounter(rs);
  const dir = addNode(enc, 'directory', { tier: 1, name: 'Mainframe', ward, ...extra });
  enc = dir.encounter;
  const file = addNode(enc, 'data', { tier: 1, name: 'Payroll', parentId: dir.node.id, content: 'numbers' });
  enc = { ...file.encounter, settings: { rootByOverkill: false, ...settings } };
  return { enc, dir: dir.node.id, file: file.node.id, s: startSession(enc, rs) };
}
const dcOf = (enc: Encounter, s: Session, id: string) => buildView(enc, s, rs, { gm: true }).nodes.find((n) => n.id === id)!.dc!;

describe('Esper Genesis techno-arcana', () => {
  it('speaks of esper powers', () => {
    const A = arcanaOf(rs);
    expect([A.detect, A.dispel, A.open, A.level]).toEqual(['Esper Sense', 'Unravel Effect', 'Lock Breaker', 'rank']);
    expect(arcanaOf(starfinder1e).identifyCheck).toBe('Mysticism');
  });

  it('Magnetic Seal adds 10; Lock Breaker suppresses it for 10 minutes', () => {
    const { enc, dir, s } = net(preset('magnetic-seal'));
    const base = dcOf(enc, s, dir) - 10;
    const t = act(enc, s, { type: 'knock', nodeId: dir });
    expect(t.nodes[dir]!.ward!.suppressedUntil).toBe(s.round + 100);
    expect(dcOf(enc, t, dir)).toBe(base);
  });

  it('System Lock makes the DC the esper save DC', () => {
    const { enc, dir, s } = net(preset('system-lock', 19));
    expect(dcOf(enc, s, dir)).toBe(19);
  });

  it('Programmed Trigger explodes as the node opens', () => {
    const { enc, dir, s } = net(preset('programmed-trigger'));
    const t = act(enc, s, hack(dir, 40));
    expect(t.log.find((l) => l.event === 'glyph')!.text).toMatch(/Programmed Trigger.*lightning damage \(5d8\).*DC 15 Dexterity/);
  });

  it('Sensor Trigger sets off every alarm and trace', () => {
    let { enc, dir } = net(preset('sensor-trigger'));
    const alarm = addNode(enc, 'alarm', { tier: 1, name: 'Siren', variant: 'siren', parentId: dir });
    enc = alarm.encounter;
    const t = act(enc, startSession(enc, rs), hack(dir, 40));
    expect(events(t)).toContain('glyph-alarm');
    expect(t.nodes[alarm.node.id]!.fired).toBe(true);
  });

  it('a negation lattice bars hacking; Unravel Effect below its rank needs a channeling check', () => {
    const { enc, dir, s } = net(preset('negation-lattice'));
    expect(() => act(enc, s, hack(dir, 40))).toThrow();
    expect(() => act(enc, s, { type: 'dispel', nodeId: dir, slot: 4 })).toThrow(/DC 16/);
    const t = act(enc, s, { type: 'dispel', nodeId: dir, slot: 4, check: ck(16) });
    expect(t.nodes[dir]!.ward!.ended).toBe(true);
    expect(act(enc, t, hack(dir, 40)).nodes[dir]!.unlocked).toBe(true);
  });

  it('Esper Sense, then Lore identifies and a hacker\'s kit wipes a trigger', () => {
    const { enc, dir, s } = net(preset('programmed-trigger'));
    expect(playerView(enc, s, rs).nodes.find((n) => n.id === dir)!.ward).toBeUndefined();
    let t = act(enc, s, { type: 'detectMagic' });
    expect(playerView(enc, t, rs).nodes.find((n) => n.id === dir)!.ward).toMatchObject({ kind: 'glyph', school: 'metaphase', sensed: true });
    t = act(enc, t, { type: 'wardCheck', nodeId: dir, purpose: 'identify', check: ck(13) });
    expect(playerView(enc, t, rs).nodes.find((n) => n.id === dir)!.ward!.name).toBe('Programmed Trigger');
    t = act(enc, t, { type: 'wardCheck', nodeId: dir, purpose: 'unravel', check: ck(15, ['no-black-hat']) });
    expect(t.nodes[dir]!.ward!.ended).toBe(true);
    expect(events(act(enc, t, hack(dir, 40)))).not.toContain('glyph');
  });

  it('"Only with Black Hat" refuses a hand hack without it', () => {
    const { enc, dir, s } = net(preset('programmed-trigger'), {}, { wardHack: 'blackhat' });
    const t = act(enc, s, { type: 'detectMagic' });
    expect(() => act(enc, t, { type: 'wardCheck', nodeId: dir, purpose: 'unravel', check: ck(30, ['no-black-hat']) })).toThrow(/Black Hat/);
    expect(act(enc, t, { type: 'wardCheck', nodeId: dir, purpose: 'unravel', check: ck(30) }).nodes[dir]!.ward!.ended).toBe(true);
  });

  it('Illusory Design hides a node until Investigation on its parent', () => {
    let enc = createEncounter(rs);
    const dir = addNode(enc, 'directory', { tier: 1, name: 'Mainframe' });
    enc = dir.encounter;
    const vault = addNode(enc, 'data', { tier: 1, name: 'Black ledger', parentId: dir.node.id, ward: preset('illusory-design', 14) });
    enc = vault.encounter;
    let t = act(enc, startSession(enc, rs), hack(dir.node.id, 40));
    expect(t.nodes[vault.node.id]!.discovered).toBe(false);
    t = act(enc, t, { type: 'wardCheck', nodeId: dir.node.id, purpose: 'find', check: ck(14) });
    expect(t.nodes[vault.node.id]!.discovered).toBe(true);
  });

  it('the password quiets a seal and is never sent to players', () => {
    const { enc, dir, s } = net({ ...preset('magnetic-seal'), password: 'Halcyon' });
    const t = act(enc, s, { type: 'wardWord', nodeId: dir, text: 'halcyon' });
    expect(t.nodes[dir]!.ward!.suppressedUntil).toBe(s.round + 10);
    expect(JSON.stringify(playerView(enc, t, rs))).not.toMatch(/halcyon/i);
  });

  it('wards survive export and import with the lock sim\'s layout', () => {
    const { enc } = net({ ...preset('programmed-trigger'), password: 'x', note: 'n' });
    const back = importFile(exportEncounter(enc))[0]!;
    expect(back.nodes.find((n) => n.ward)!.ward).toEqual(enc.nodes.find((n) => n.ward)!.ward);
  });
});

describe('Esper Vault template', () => {
  it('is valid and can be beaten with techno-arcana', async () => {
    const { TEMPLATES, buildTemplate } = await import('../src/app/templates');
    const { validateGraph } = await import('../src/engine');
    const enc = { ...buildTemplate(rs, TEMPLATES.find((t) => t.id === 'esper-vault')!), settings: { rootByOverkill: false } };
    expect(validateGraph(enc, rs)).toEqual([]);
    const id = (name: string) => enc.nodes.find((n) => n.name === name)!.id;
    let t = startSession(enc, rs);
    t = act(enc, t, hack(id('Archive Gateway'), 40));
    expect(events(t)).toContain('glyph-alarm');
    t = act(enc, t, { type: 'wardWord', nodeId: id('Sealed Archive'), text: 'halcyon' });
    t = act(enc, t, hack(id('Sealed Archive'), dcOf(enc, t, id('Sealed Archive'))));
    expect(t.nodes[id('Sealed Archive')]!.unlocked).toBe(true);
    expect(dcOf(enc, t, id('Research Terminal'))).toBe(17 + (enc.nodes.some((n) => n.type === 'security') ? 2 : 0));
    t = act(enc, t, hack(id('Research Terminal'), 40));
    expect(t.nodes[id('True Vault')]!.discovered).toBe(false);
    t = act(enc, t, { type: 'detectMagic' });
    expect(t.nodes[id('True Vault')]!.discovered).toBe(true);
    t = act(enc, t, hack(id('True Vault'), 40));
    t = act(enc, t, { type: 'dispel', nodeId: id('Esper Core'), slot: 6 });
    t = act(enc, t, hack(id('Esper Core'), 40));
    expect(t.root).toBe(true);
  });
});
