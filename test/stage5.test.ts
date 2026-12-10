import { describe, expect, it } from 'vitest';
import { ActionError, addNode, applyAction, attemptHack, buildView, gmAddHacker, gmUpdateHacker, seededRng, startSession } from '../src/engine';
import type { Encounter, NetNode, Session } from '../src/engine';
import { eg, sampleNetwork, total } from './helpers';

function dynamic(enc: Encounter, extra: Record<string, boolean | number | string> = {}): Encounter {
  return { ...enc, settings: { ...enc.settings, dynamicHacking: true, ...extra } };
}

function withAlarmOn(enc: Encounter, guarded: string): { enc: Encounter; alarm: NetNode } {
  const r = addNode(enc, 'alarm', { name: 'alarm', tier: 2, variant: 'siren', guards: [guarded], trigger: 'fail' });
  return { enc: r.encounter, alarm: r.node };
}

function twoHackers(enc: Encounter): Session {
  return gmAddHacker(startSession(enc, eg), eg, 'Support');
}

describe('Dynamic Hacking', () => {
  it('is off by default: anyone can hack and approaches are ignored', () => {
    const { enc, ids } = sampleNetwork();
    const s = twoHackers(enc);
    const out = attemptHack(enc, s, eg, ids.dir!, { ...total(30), actor: 'h2', approach: 'process' });
    expect(out.session.nodes[ids.dir!]!.unlocked).toBe(true);
  });

  it('only lets the lead hack; supports assist and lower the next DC by 2', () => {
    const { enc: base, ids } = sampleNetwork();
    const enc = dynamic(base);
    let s = twoHackers(enc);
    expect(() => attemptHack(enc, s, eg, ids.dir!, { ...total(30), actor: 'h2' })).toThrow(/Support/);
    s = applyAction(enc, s, eg, { type: 'assist', check: total(10) }, { role: 'gm', actor: 'h2' });
    expect(s.assist).toBe(2);
    expect(buildView(enc, s, eg, { gm: true }).assist).toBe(2);
    // Tier 1 directory is DC 12; with the assist, 10 is enough. The assist is then used up.
    const out = attemptHack(enc, s, eg, ids.dir!, { ...total(10), actor: 'h1' });
    expect(out.result.success).toBe(true);
    expect(out.session.assist).toBe(0);
  });

  it('caps the assist at 4 and refuses an assist from the lead', () => {
    const { enc: base } = sampleNetwork();
    const enc = dynamic(base);
    let s = twoHackers(enc);
    for (let i = 0; i < 3; i++) s = applyAction(enc, s, eg, { type: 'assist', check: total(20) }, { role: 'gm', actor: 'h2' });
    expect(s.assist).toBe(4);
    expect(() => applyAction(enc, s, eg, { type: 'assist', check: total(20) }, { role: 'gm', actor: 'h1' })).toThrow(/lead/);
  });

  it('GM can make another hacker the lead', () => {
    const { enc } = sampleNetwork();
    const s = gmUpdateHacker(twoHackers(dynamic(enc)), eg, 'h2', { role: 'lead' });
    expect(s.hackers.h2!.role).toBe('lead');
    expect(s.hackers.h1!.role).toBe('support');
    expect(buildView(dynamic(enc), s, eg, { gm: true }).leadId).toBe('h2');
  });

  it('Deceive: a narrow failure does not set off countermeasures; a bad one does', () => {
    const { enc: base, ids } = sampleNetwork();
    const { enc: e2, alarm } = withAlarmOn(base, ids.dir!);
    const enc = dynamic(e2);
    const s = startSession(enc, eg);
    const narrow = attemptHack(enc, s, eg, ids.dir!, { ...total(10), approach: 'deceive' }, { rng: seededRng(1) });
    expect(narrow.session.nodes[alarm.id]?.fired).toBeFalsy();
    expect(narrow.session.failures).toBe(1);
    const bad = attemptHack(enc, s, eg, ids.dir!, { ...total(2), approach: 'deceive' }, { rng: seededRng(1) });
    expect(bad.session.nodes[alarm.id]?.fired).toBe(true);
  });

  it('Process: success reveals guarding countermeasures without opening the node', () => {
    const { enc: base, ids } = sampleNetwork();
    const { enc: e2, alarm } = withAlarmOn(base, ids.dir!);
    const enc = dynamic(e2);
    const s = startSession(enc, eg);
    const out = attemptHack(enc, s, eg, ids.dir!, { ...total(20), approach: 'process' }, { rng: seededRng(2) });
    expect(out.session.nodes[ids.dir!]!.unlocked).toBe(false);
    expect(out.session.nodes[alarm.id]!.discovered).toBe(true);
    expect(out.session.log.at(-1)!.text).toMatch(/alarm/);
    expect(buildView(enc, out.session, eg).nodes.some((n) => n.id === alarm.id)).toBe(true);
  });

  it('countermeasures cost the hacker CP, and at half CP checks are 2 harder', () => {
    const { enc: base, ids } = sampleNetwork();
    const { enc: e2 } = withAlarmOn(base, ids.dir!);
    const enc = dynamic(e2);
    const s = startSession(enc, eg);
    const max = s.hackers.h1!.maxCp;
    const out = attemptHack(enc, s, eg, ids.dir!, total(1), { rng: seededRng(3) });
    expect(out.session.hackers.h1!.cp).toBeLessThan(max);

    const low = gmUpdateHacker(s, eg, 'h1', { cp: Math.floor(max / 2) });
    // DC 12 + 2 = 14: 12 now fails.
    expect(attemptHack(enc, low, eg, ids.dir!, total(12)).result.success).toBe(false);
    expect(attemptHack(enc, low, eg, ids.dir!, total(14)).result.success).toBe(true);
  });

  it('a hacker at 0 CP from countermeasures is ejected', () => {
    const { enc: base, ids } = sampleNetwork();
    const { enc: e2 } = withAlarmOn(base, ids.dir!);
    const enc = dynamic(e2);
    const s = gmUpdateHacker(startSession(enc, eg), eg, 'h1', { cp: 1 });
    const out = attemptHack(enc, s, eg, ids.dir!, total(1), { rng: seededRng(4) });
    expect(out.session.hackers.h1!.cp).toBe(0);
    expect(out.session.hackers.h1!.status).toBe('crashed');
  });

  it('ignores an unknown approach sent by a client', () => {
    const { enc: base, ids } = sampleNetwork();
    const enc = dynamic(base);
    const s = startSession(enc, eg);
    const out = applyAction(enc, s, eg, { type: 'hack', nodeId: ids.dir!, check: { ...total(30), approach: 'nuke' as never } }, { role: 'gm', actor: 'h1' });
    expect(out.nodes[ids.dir!]!.unlocked).toBe(true);
  });
});

describe('class options', () => {
  const on = (enc: Encounter): Encounter => ({ ...enc, settings: { ...enc.settings, classOptions: true } });

  it('are off by default', () => {
    const { enc } = sampleNetwork();
    const s = gmUpdateHacker(startSession(enc, eg), eg, 'h1', { cls: 'cybermancer' });
    expect(() => applyAction(enc, s, eg, { type: 'talentRestore' }, { role: 'gm', actor: 'h1' })).toThrow(/off/);
    expect(eg.modifiers(enc).some((m) => m.id === 'cybermancer')).toBe(false);
    expect(eg.modifiers(on(enc)).some((m) => m.id === 'cybermancer')).toBe(true);
  });

  it('Cybermancer restores CP; others cannot', () => {
    const { enc: base } = sampleNetwork();
    const enc = on(base);
    let s = gmUpdateHacker(startSession(enc, eg), eg, 'h1', { cls: 'cybermancer', cp: 2 });
    s = applyAction(enc, s, eg, { type: 'talentRestore' }, { role: 'hacker', actor: 'h1', rng: seededRng(5) });
    expect(s.hackers.h1!.cp).toBeGreaterThan(2);
    const plain = gmUpdateHacker(startSession(enc, eg), eg, 'h1', { cls: null });
    expect(() => applyAction(enc, plain, eg, { type: 'talentRestore' }, { role: 'hacker', actor: 'h1' })).toThrow(/Cybermancer/);
  });

  it('Engineer bypasses a lockout without a check', () => {
    const { enc: base } = sampleNetwork();
    let enc = on(base);
    const r = addNode(enc, 'lockout', { name: 'lock', tier: 2 });
    enc = r.encounter;
    let s = applyAction(enc, startSession(enc, eg), eg, { type: 'gmFire', nodeId: r.node.id }, { role: 'gm' });
    expect(s.lockout).not.toBeNull();
    expect(() => applyAction(enc, s, eg, { type: 'engineerBypass' }, { role: 'hacker', actor: 'h1' })).toThrow(/Engineer/);
    s = gmUpdateHacker(s, eg, 'h1', { cls: 'engineer' });
    s = applyAction(enc, s, eg, { type: 'engineerBypass' }, { role: 'hacker', actor: 'h1' });
    expect(s.lockout).toBeNull();
  });

  it('sanitises the class a client sends', () => {
    const { enc } = sampleNetwork();
    const s = gmUpdateHacker(startSession(enc, eg), eg, 'h1', { cls: 'wizard' as never });
    expect(s.hackers.h1!.cls).toBeNull();
  });

  it('only the GM can change roles and classes online', () => {
    const { enc } = sampleNetwork();
    expect(() =>
      applyAction(enc, startSession(enc, eg), eg, { type: 'gmUpdateHacker', hackerId: 'h1', patch: { cls: 'engineer' } }, { role: 'hacker', actor: 'h1' }),
    ).toThrow(ActionError);
  });
});

describe('Starfinder 1e ruleset', async () => {
  const { starfinder1e: sf } = await import('../src/rulesets/starfinder-1e');
  const { createEncounter } = await import('../src/engine');

  it('uses DC 13 + 4 x tier, with tier 0 at 10, firewalls +2 and root at +20', () => {
    expect(sf.tierDc(0)).toBe(10);
    expect(sf.tierDc(1)).toBe(17);
    expect(sf.tierDc(10)).toBe(53);
    const enc = createEncounter(sf);
    const fw = addNode(enc, 'firewall', { tier: 3 }).node;
    const root = addNode(enc, 'root', { tier: 3 }).node;
    expect(sf.nodeDc(fw, { encounter: enc })).toBe(27);
    expect(sf.nodeDc(root, { encounter: enc })).toBe(45);
  });

  it('adds the Security node tier to every other DC until it is hacked', () => {
    let enc = createEncounter(sf);
    const sec = addNode(enc, 'security', { tier: 4, locked: true });
    enc = sec.encounter;
    const dir = addNode(enc, 'directory', { tier: 1 });
    enc = dir.encounter;
    const s = startSession(enc, sf);
    expect(sf.nodeDc(dir.node, { encounter: enc, session: s })).toBe(21);
    const hacked = attemptHack(enc, s, sf, sec.node.id, total(99)).session;
    expect(sf.nodeDc(dir.node, { encounter: enc, session: hacked })).toBe(17);
  });

  it('rolls one d20 whatever the mode, and has no advantage modifiers', () => {
    expect(sf.diceForMode('advantage')).toBe(1);
    expect(sf.totalFromDice([7], 5, 'advantage')).toBe(12);
    expect(sf.modifiers(createEncounter(sf)).every((m) => m.mode === null)).toBe(true);
    expect(sf.rollModes).toBe(false);
  });

  it('works with every built-in template', async () => {
    const { TEMPLATES, buildTemplate } = await import('../src/app/templates');
    const { validateGraph } = await import('../src/engine');
    for (const t of TEMPLATES) for (const rs of [eg, sf]) expect(validateGraph(buildTemplate(rs, t), rs)).toEqual([]);
  });
});

describe('Esper Genesis MTG device-rating preset', async () => {
  const { esperGenesisMtg: mtg } = await import('../src/rulesets/esper-genesis-mtg');
  const { createEncounter } = await import('../src/engine');
  it('uses DC 10 + firewall + rating for ratings 0 to 4', () => {
    expect(mtg.tiers.map((t) => t.dc)).toEqual([11, 13, 16, 18, 20]);
    const enc = createEncounter(mtg);
    expect(mtg.nodeDc(addNode(enc, 'root', { tier: 2 }).node, { encounter: enc })).toBe(21);
  });
  it('scales template tiers into its 0 to 4 range', async () => {
    const { TEMPLATES, buildTemplate } = await import('../src/app/templates');
    const enc = buildTemplate(mtg, TEMPLATES.find((t) => t.id === 'blacksite')!);
    expect(Math.max(...enc.nodes.map((n) => n.tier))).toBeLessThanOrEqual(4);
  });
});

describe('media links in files', async () => {
  const { splitLinks, mediaKind } = await import('../src/app/components/FileText');
  it('finds https links and leaves trailing punctuation out', () => {
    expect(splitLinks('See https://x.test/a.png. Then http://no.test')).toEqual([
      { text: 'See ' },
      { url: 'https://x.test/a.png' },
      { text: '. Then http://no.test' },
    ]);
  });
  it('knows pictures, audio and video by extension', () => {
    expect(mediaKind('https://x.test/a.JPG?w=2')).toBe('image');
    expect(mediaKind('https://x.test/a.mp3')).toBe('audio');
    expect(mediaKind('https://x.test/a.webm')).toBe('video');
    expect(mediaKind('https://x.test/page')).toBeNull();
  });
});
