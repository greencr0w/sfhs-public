import { addNode, createEncounter } from '../engine';
import type { ControlEffect, Encounter, NetNode, Objective, Ruleset } from '../engine';
import { TYPE_LABEL } from './labels';

/**
 * Built-in starter networks. Each is a list of nodes by key; positions are laid
 * out automatically as a tree. Tiers are written on the 0 to 10 scale and
 * scaled to the ruleset's own range (for example the MTG preset's 0 to 4).
 */

/** guardKeys: nodes a countermeasure guards. routeKeys: more parents (converging routes in). */
type Partial2 = Partial<NetNode> & {
  guardKeys?: string[];
  routeKeys?: string[];
  /** Extra routes in that are secret back doors. */
  secretRouteKeys?: string[];
  /** Nodes that must be open first (two keys). */
  requireKeys?: string[];
  /** Control effects: [kind, node key]. */
  effectKeys?: [ControlEffect['kind'], string][];
};
type Spec = [key: string, type: NetNode['type'], parent: string, partial?: Partial2];

export interface Template {
  id: string;
  name: string;
  description: string;
  /** Shown first, and starts the tutorial on the run screen. */
  tutorial?: boolean;
  specs: Spec[];
  settings?: Encounter['settings'];
  failureThreshold?: number;
  /** Objectives by spec key: [kind, node key, label]. */
  objectives?: [kind: Objective['kind'], key?: string, label?: string, rewards?: Objective['rewards']][];
  payload?: string;
  requireJackOut?: boolean;
  heatLimit?: number;
  sweepRounds?: number;
  resecure?: boolean;
  /** Table extras (timing bar, planning, complications). The rival's target is a spec key. */
  extras?: Pick<Encounter, 'timingBar' | 'planning' | 'complications'> & { rival?: { name: string; bonus: number; targetKey?: string } };
}

const X_GAP = 180;
const Y_GAP = 160;

/** Lays a tree out top-down: each leaf gets a column, parents sit over their children. */
export function layoutTree(enc: Encounter): Encounter {
  const kids = new Map<string, NetNode[]>();
  for (const n of enc.nodes) if (n.parentId) kids.set(n.parentId, [...(kids.get(n.parentId) ?? []), n]);
  const pos = new Map<string, { x: number; y: number }>();
  let col = 0;
  const place = (n: NetNode, depth: number): number => {
    const ch = kids.get(n.id) ?? [];
    let x: number;
    if (ch.length === 0) x = col++ * X_GAP;
    else {
      const xs = ch.map((c) => place(c, depth + 1));
      x = (Math.min(...xs) + Math.max(...xs)) / 2;
    }
    pos.set(n.id, { x, y: depth * Y_GAP });
    return x;
  };
  const root = enc.nodes.find((n) => !n.parentId);
  if (root) place(root, 0);
  return { ...enc, nodes: enc.nodes.map((n) => ({ ...n, position: pos.get(n.id) ?? n.position })) };
}

export function scaleTier(rs: Ruleset, tier: number): number {
  if (rs.minTier === 0 && rs.maxTier === 10) return tier;
  return Math.max(rs.minTier, Math.min(rs.maxTier, Math.round(rs.minTier + (tier / 10) * (rs.maxTier - rs.minTier))));
}

export function buildTemplate(rs: Ruleset, t: Template): Encounter {
  let enc = createEncounter(rs, t.name);
  const ids: Record<string, string> = { entry: enc.nodes[0]!.id };
  for (const [k0, type, parent, partial = {}] of t.specs) {
    if (!rs.nodeTypes.includes(type)) continue;
    const { guardKeys, routeKeys, secretRouteKeys, requireKeys, effectKeys, ...rest } = partial;
    const main = ids[parent] ?? ids.entry!;
    const key = (k: string) => ids[k];
    const extra = [...(routeKeys ?? []), ...(secretRouteKeys ?? [])].map(key).filter((x): x is string => !!x && x !== main);
    const secret = (secretRouteKeys ?? []).map(key).filter((x): x is string => !!x && extra.includes(x));
    const r = addNode(enc, type, {
      ...rest,
      tier: scaleTier(rs, rest.tier ?? 0),
      parentId: main,
      ...(extra.length ? { extraParentIds: [...new Set(extra)] } : {}),
      ...(secret.length ? { hiddenRoutes: secret } : {}),
      guards: (guardKeys ?? []).map((k) => ids[k]).filter((x): x is string => !!x),
    });
    enc = r.encounter;
    ids[k0] = r.node.id;
  }
  // Keys to nodes that come later in the list (requires, effects) are filled in once every node exists.
  for (const [k0, , , partial = {}] of t.specs) {
    const id = ids[k0];
    if (!id) continue;
    const requires = (partial.requireKeys ?? []).map((k) => ids[k]).filter((x): x is string => !!x);
    const effects = (partial.effectKeys ?? []).flatMap(([kind, k]) => (ids[k] ? [{ kind, nodeId: ids[k]! }] : []));
    if (requires.length || effects.length)
      enc = { ...enc, nodes: enc.nodes.map((n) => (n.id === id ? { ...n, ...(requires.length ? { requires } : {}), ...(effects.length ? { effects } : {}) } : n)) };
  }
  enc = layoutTree(enc);
  return {
    ...enc,
    description: t.description,
    ...(t.tutorial ? { tutorial: true } : {}),
    settings: { ...(t.settings ?? {}) },
    failureThreshold: t.failureThreshold ?? enc.failureThreshold,
    ...(t.objectives
      ? {
          objectives: t.objectives
            .filter(([, key]) => !key || ids[key])
            .map(([kind, key, label, rewards], i) => ({
              id: `o${i + 1}`,
              kind,
              ...(key ? { nodeId: ids[key] } : {}),
              ...(label ? { label } : {}),
              ...(rewards?.length ? { rewards } : {}),
            })),
        }
      : {}),
    ...(t.payload ? { payload: t.payload } : {}),
    ...(t.requireJackOut ? { requireJackOut: true } : {}),
    ...(t.heatLimit ? { heatLimit: t.heatLimit } : {}),
    ...(t.sweepRounds ? { sweepRounds: t.sweepRounds } : {}),
    ...(t.resecure ? { resecure: true } : {}),
    ...(t.extras?.timingBar ? { timingBar: true } : {}),
    ...(t.extras?.planning ? { planning: { ...t.extras.planning } } : {}),
    ...(t.extras?.complications ? { complications: { ...t.extras.complications } } : {}),
    ...(t.extras?.rival
      ? { rival: { name: t.extras.rival.name, bonus: t.extras.rival.bonus, ...(t.extras.rival.targetKey && ids[t.extras.rival.targetKey] ? { targetId: ids[t.extras.rival.targetKey] } : {}) } }
      : {}),
  };
}

export const TUTORIAL_NAME = 'Tutorial: Training Sim';

export const TEMPLATES: Template[] = [
  {
    id: 'tutorial',
    name: TUTORIAL_NAME,
    tutorial: true,
    description: 'A tiny practice network with step-by-step instructions on the run screen. Start here.',
    specs: [
      ['welcome', 'data', 'entry', { name: 'Read Me', locked: false, visibleAtStart: true, content: 'Welcome, trainee. Hack the Training Folder to see what is inside. Somewhere in there is a password.' }],
      ['folder', 'directory', 'entry', { name: 'Training Folder', tier: 0 }],
      ['note', 'data', 'folder', { name: 'Sticky Note', tier: 0, content: 'Vault password: orchid\n(Type it into the password box on the Vault.)' }],
      ['vault', 'data', 'folder', { name: 'Vault', tier: 4, password: 'orchid', content: 'You got in with the password, no roll needed. Passwords skip the check entirely.' }],
      ['alarm', 'alarm', 'folder', { name: 'Practice Alarm', tier: 0, variant: 'silent', guardKeys: ['vault'] }],
      ['fw', 'firewall', 'entry', { name: 'Training Firewall', tier: 0 }],
      ['door', 'control', 'fw', { name: 'Training Room Door', tier: 1, variant: 'door', content: 'The training room door slides open. Training complete!' }],
    ],
    objectives: [
      ['open', 'vault', 'Get into the Vault'],
      ['control', 'door', 'Open the training room door'],
    ],
    payload: 'Training complete. You hacked nodes, used a password and operated a control. Your real runs work the same way.',
  },
  {
    id: 'datapad',
    name: 'Personal Datapad',
    description: 'Four nodes and one password. A quick hack for a few minutes of play.',
    specs: [
      ['home', 'directory', 'entry', { name: 'Home Screen', tier: 1 }],
      ['msgs', 'data', 'home', { name: 'Messages', tier: 1, content: 'Meet at the docks, berth 9, after second shift. Bring the chip.' }],
      ['photos', 'data', 'home', { name: 'Photos', tier: 1, content: 'Holo-stills of a warehouse door. A keypad code is scrawled on the wall: 4471.' }],
      ['secure', 'data', 'home', { name: 'Secure Notes', tier: 2, password: '4471', content: 'Account numbers and a list of names with ticks beside them.' }],
      ['lock', 'lockout', 'home', { name: 'Pad Lockout', tier: 1 }],
    ],
  },
  {
    id: 'office',
    name: 'Corporate Office',
    description: 'A mid-level company network: a firewall, a Security Daemon, files worth stealing, cameras and an alarm.',
    specs: [
      ['public', 'directory', 'entry', { name: 'Public Portal', tier: 1, content: 'Welcome to Halvorsen Logistics.' }],
      ['news', 'data', 'public', { name: 'Company News', tier: 0, content: 'Quarterly results are up. Audit next week.' }],
      ['fw', 'firewall', 'entry', { name: 'Corporate Firewall', tier: 3 }],
      ['daemon', 'security', 'fw', { name: 'Security Daemon', tier: 3 }],
      ['hr', 'directory', 'fw', { name: 'HR Records', tier: 2 }],
      ['staff', 'data', 'hr', { name: 'Staff List', tier: 2, content: 'Security chief: R. Okonkwo. Night shift: two guards, rounds every 20 minutes.' }],
      ['exec', 'data', 'hr', { name: 'Executive Memo', tier: 3, membersOnly: true, content: 'Shred the audit files before Friday.' }],
      ['facilities', 'directory', 'fw', { name: 'Facilities', tier: 3 }],
      ['cams', 'control', 'facilities', { name: 'Security Cameras', tier: 3, variant: 'camera', content: 'The cameras loop old footage.' }],
      ['doors', 'control', 'facilities', { name: 'Office Doors', tier: 3, variant: 'door', content: 'Every office door unlocks.' }],
      ['alarm', 'alarm', 'facilities', { name: 'Building Alarm', tier: 3, variant: 'siren' }],
      ['finance', 'directory', 'fw', { name: 'Finance', tier: 4 }],
      ['ledger', 'data', 'finance', { name: 'Real Ledger', tier: 4, content: 'Two sets of books. The second one shows the missing 2 million credits.' }],
      ['wipe', 'wipe', 'finance', { name: 'Purge Protocol', tier: 3, trigger: 'threshold', guardKeys: ['ledger'] }],
    ],
    objectives: [
      ['control', 'cams', 'Loop the security cameras', [{ kind: 'intel', title: 'Camera blind spots', text: 'The loop holds for 20 minutes. The east stairwell is never on camera.' }]],
      [
        'open',
        'ledger',
        'Find the real ledger',
        [
          { kind: 'loot', title: 'Ledger copy', text: 'A data chip with both sets of books. The client pays 4,000 credits for it.' },
          { kind: 'lore', title: 'Where the money went', text: 'The missing 2 million went to a shell company called Brightwater, owned by the CEO\'s brother.' },
        ],
      ],
    ],
    payload: 'The real ledger is yours: proof that Halvorsen Logistics hid 2 million credits from the audit. The client pays on delivery.',
    heatLimit: 6,
    sweepRounds: 8,
  },
  {
    id: 'two-ways-in',
    name: 'Two Ways In: Research Clinic',
    description:
      'Network logic showcase. The Lab Scheduler is shared by the staff side and the lab side: break the hard Lab Firewall for a short cut, or go the long way round while the sweep closes in. The store door needs two keys, a maintenance panel switches off the alarm, a shared password and a secret back door wait to be found, and on alert the sysadmin re-secures the last node you opened.',
    specs: [
      ['wifi', 'firewall', 'entry', { name: 'Staff Wi-Fi', tier: 1 }],
      ['portal', 'directory', 'wifi', { name: 'Staff Portal', tier: 1 }],
      ['rota', 'data', 'portal', { name: 'Duty Rota', tier: 1, content: 'Dr Venn is on nights all week. The lab is empty after 2200.\nVenn uses the same password for everything: nightjar' }],
      ['relay', 'directory', 'portal', { name: 'Maintenance Relay', tier: 2 }],
      ['labfw', 'firewall', 'entry', { name: 'Lab Firewall', tier: 6 }],
      ['sched', 'directory', 'relay', { name: 'Lab Scheduler', tier: 3, routeKeys: ['labfw'], content: 'One service, two ways in: staff book rooms through the portal, lab techs through the lab network.' }],
      ['panel', 'control', 'relay', { name: 'Maintenance Panel', tier: 2, variant: 'generic', content: 'Facilities override accepted.', effectKeys: [['disarm', 'alarm']] }],
      ['badge', 'data', 'sched', { name: "Dr Venn's Badge Token", tier: 3, password: 'nightjar', content: 'A cloned badge token for the sample store.' }],
      ['cams', 'control', 'sched', { name: 'Store Camera', tier: 3, variant: 'camera', content: 'The store camera loops an empty corridor.' }],
      ['door', 'control', 'sched', { name: 'Sample Store Door', tier: 3, variant: 'door', requireKeys: ['badge', 'cams'], content: 'The sample store door unlocks for one booking slot.' }],
      ['alarm', 'alarm', 'sched', { name: 'Store Alarm', tier: 3, variant: 'silent', guardKeys: ['door'] }],
      ['lock', 'lockout', 'sched', { name: 'Scheduler Lockout', tier: 3, lockoutScope: 'section' }],
      ['results', 'data', 'sched', { name: 'Trial Results', tier: 3, password: 'nightjar', secretRouteKeys: ['rota'], content: 'Trial 7 was stopped early. Two volunteers were moved to a private ward.' }],
    ],
    objectives: [['control', 'door', 'Open the sample store']],
    payload: 'The sample store door clicks open. You have one booking slot before anyone notices.',
    sweepRounds: 6,
    resecure: true,
  },
  {
    id: 'starship',
    name: 'Starship Systems',
    description: 'Hack a ship from the inside: doors, turrets, engines and life support, guarded by a trace and attack software.',
    settings: { connection: 'shallow' },
    specs: [
      ['crew', 'directory', 'entry', { name: 'Crew Net', tier: 2 }],
      ['manifest', 'data', 'crew', { name: 'Passenger Manifest', tier: 2, content: 'Twelve passengers. Cabin 4 is listed as "cargo".' }],
      ['log', 'data', 'crew', { name: "Captain's Log", tier: 3, content: 'We do not stop at the checkpoint. Whatever happens.' }],
      ['fw', 'firewall', 'entry', { name: 'Bridge Firewall', tier: 5 }],
      ['ops', 'directory', 'fw', { name: 'Ship Operations', tier: 5 }],
      ['doors', 'control', 'ops', { name: 'Blast Doors', tier: 5, variant: 'door', content: 'The blast doors between decks seal or open on command.' }],
      ['turret', 'control', 'ops', { name: 'Point Defence Turret', tier: 6, variant: 'turret', content: 'The turret powers down and stows.' }],
      ['engines', 'control', 'ops', { name: 'Engine Control', tier: 6, variant: 'ship', content: 'Engines cut to idle. The ship drifts.' }],
      ['life', 'control', 'ops', { name: 'Life Support', tier: 5, variant: 'generic', content: 'Air scrubbers on one deck can be switched off or on.' }],
      ['trace', 'trace', 'ops', { name: 'Intrusion Trace', tier: 5, variant: 'located' }],
      ['ice', 'threat', 'ops', { name: 'Sentinel ICE', tier: 5, guardKeys: ['engines', 'turret'] }],
      ['root', 'root', 'fw', { name: 'Ship Core', tier: 5 }],
    ],
  },
  {
    id: 'blacksite',
    name: 'Military Black Site',
    description: 'A hard, layered network for experienced hackers: two firewalls, concealed data, a fake shell, feedback and a purge.',
    failureThreshold: 4,
    specs: [
      ['gate', 'directory', 'entry', { name: 'Gate Terminal', tier: 4 }],
      ['roster', 'data', 'gate', { name: 'Guard Roster', tier: 4, content: 'Shift change at 0300. Gate 2 is short-staffed.' }],
      ['fw1', 'firewall', 'entry', { name: 'Outer Firewall', tier: 6 }],
      ['daemon', 'security', 'fw1', { name: 'Watch Daemon', tier: 6 }],
      ['feedback', 'feedback', 'fw1', { name: 'Feedback Loop', tier: 6 }],
      ['fw2', 'firewall', 'fw1', { name: 'Inner Firewall', tier: 7 }],
      ['research', 'directory', 'fw2', { name: 'Research', tier: 7 }],
      ['project', 'data', 'research', { name: 'Project Lantern', tier: 7, content: 'Subject 9 shows esper resonance beyond safe limits. Containment holding.' }],
      ['hidden', 'data', 'research', { name: 'Off-Book Files', tier: 8, hidden: true, content: 'Transfer orders for Subject 9. Destination: unlisted orbital.' }],
      ['shell', 'fake-shell', 'research', { name: 'Decoy Archive', tier: 7, guardKeys: ['project'], content: 'Agricultural yield studies, 2nd quarter.' }],
      ['purge', 'wipe', 'research', { name: 'Purge Protocol', tier: 7, trigger: 'threshold' }],
      ['reveal', 'reveal', 'fw2', { name: 'Sensor Sweep', tier: 6 }],
      ['security', 'directory', 'fw2', { name: 'Base Security', tier: 7 }],
      ['turrets', 'control', 'security', { name: 'Perimeter Turrets', tier: 8, variant: 'turret', content: 'The perimeter turrets stand down.' }],
      ['drone', 'alarm', 'security', { name: 'Drone Response', tier: 7, variant: 'drone' }],
      ['hunter', 'threat', 'security', { name: 'Hunter-Killer ICE', tier: 7, guardKeys: ['turrets'] }],
    ],
  },
  {
    id: 'ice-gauntlet',
    name: 'ICE Gauntlet',
    description: 'A hardened relay station with one of each ICE puzzle: port knock, cipher rotors, passphrase, packet routing, firewall rules, signal sweep, packet crafting and IDS thresholds.',
    specs: [
      ['lobby', 'directory', 'entry', { name: 'Relay Lobby', tier: 1, content: 'Maintenance terminal. A sticky note: "mail first, then web, then the old ways".' }],
      ['knock', 'data', 'lobby', { name: 'Maintenance Daemon', tier: 1, content: 'Daemon log: the rotor key this shift is 3C 9B FF.', puzzle: { kind: 'portknock', mode: 'or', clue: 'The daemon only listens after the right knock. "mail first, then web, then the old ways."', sequence: [3, 5, 2] } }],
      ['fw', 'firewall', 'entry', { name: 'Perimeter Firewall', tier: 2, puzzle: { kind: 'firewall', mode: 'and', clue: 'Three rules stand open. Diagnostics show traffic for remote shells, then encrypted web, then name lookups.', rules: ['SSH', 'TLS', 'DNS'] } }],
      ['crypt', 'directory', 'fw', { name: 'Key Exchange', tier: 2, puzzle: { kind: 'rotors', mode: 'and', clue: 'Three cipher rotors guard the key exchange. Align them to the session key.', sequence: [2, 5, 7] } }],
      ['mesh', 'directory', 'crypt', { name: 'Relay Mesh', tier: 3, puzzle: { kind: 'routing', mode: 'hints', clue: 'The packet must reach the core through the relay mesh. Half the routing table is corrupted.', sequence: [6, 3, 4, 1, 2] } }],
      ['core', 'data', 'mesh', { name: 'Core Archive', tier: 3, content: 'Station manifests, and a shipment that never officially existed.', puzzle: { kind: 'passphrase', mode: 'hints', clue: 'Intercepted packet: TJOHVMBSJUZ. The sysadmin rotates the alphabet.', answer: 'singularity' } }],
      ['uplink', 'directory', 'lobby', { name: 'Satellite Uplink', tier: 2, content: 'Uplink telemetry. IDS calibration sheet: Rate 3, Size 1, Entropy 4.', puzzle: { kind: 'sweep', mode: 'and', clue: 'A frequency-hopping uplink. The maintenance log lists hops on channels 7, 22 and 31.', sequence: [7, 22, 31] } }],
      ['filter', 'directory', 'uplink', { name: 'Packet Filter', tier: 2, puzzle: { kind: 'packet', mode: 'or', clue: 'The filter passes only control traffic: SYN 01, ACK 10, PSH 00, URG 11.', sequence: [1, 2, 0, 3] } }],
      ['sensors', 'control', 'filter', { name: 'Docking Clamps', tier: 3, variant: 'door', content: 'The docking clamps release.', puzzle: { kind: 'ids', mode: 'and', clue: 'Three intrusion sensors watch the clamp controller. Tune each to its calibrated threshold.', sequence: [3, 1, 4] } }],
      ['alarm', 'alarm', 'fw', { name: 'Intrusion Alarm', tier: 2, variant: 'siren', guardKeys: ['crypt', 'mesh'] }],
      ['ids-alarm', 'alarm', 'filter', { name: 'IDS Alarm', tier: 2, variant: 'silent', trigger: 'fail5', guardKeys: ['sensors'] }],
    ],
  },
  {
    id: 'data-heist',
    name: 'Data Heist: Vanta Biotech',
    description:
      'A heist with every table extra: a planning phase to scout the lab, a complications deck every 2 rounds, a timing bar on checks, a code matrix and a signal trace that give an edge, and a rival hacker racing the crew to the research vault.',
    specs: [
      ['gate', 'firewall', 'entry', { name: 'Lab Gateway', tier: 2 }],
      ['staff', 'directory', 'gate', { name: 'Staff Share', tier: 1, content: 'Shift rota: the night admin logs in at 02:00. Someone wrote the vault ICE codes on a whiteboard, half erased.' }],
      ['rota', 'data', 'staff', { name: 'Security Rota', tier: 1, content: 'Guard change at the top of every hour. Camera loop on floor 3 is broken.' }],
      ['research', 'directory', 'gate', {
        name: 'Research Net',
        tier: 3,
        puzzle: { kind: 'matrix', mode: 'edge', clue: 'Research Net ICE: chain the breach codes into the buffer. Every extra target loosens it further.', grid: [2, 1, 3, 3, 0, 1, 4, 4, 1, 0, 0, 3, 2, 0, 1, 1, 2, 5, 3, 0, 1, 1, 4, 5, 5], targets: [[0, 3], [3, 4, 4], [4, 4, 5]], buffer: 7, sequence: [3, 13, 11, 6, 7, 17] },
      }],
      ['cams', 'control', 'research', { name: 'Lab Cameras', tier: 2, variant: 'camera', content: 'The cameras loop old footage.' }],
      ['vault', 'data', 'research', {
        name: 'Project Lazarus Vault',
        tier: 4,
        content: 'Project Lazarus: trial results for a nerve-regrowth serum, and a list of test subjects who never left the building.',
        puzzle: { kind: 'trace', mode: 'edge', clue: 'The vault bus reroutes itself. Trace the key signal from the lit pin to its exit before it moves.', lanes: 6, cols: 10, start: 2, seed: 424242, reroute: 25 },
      }],
      ['trace', 'trace', 'research', { name: 'Vanta Trace', tier: 3, variant: 'located', guardKeys: ['vault'] }],
      ['alarm', 'alarm', 'gate', { name: 'Lobby Alarm', tier: 2, variant: 'siren', trigger: 'fail5' }],
    ],
    objectives: [['open', 'vault', 'Steal the Project Lazarus files']],
    payload: 'The Lazarus files are yours. Somewhere across the city, Nyx is cursing your name.',
    heatLimit: 7,
    sweepRounds: 8,
    extras: {
      timingBar: true,
      planning: { rolls: 3, dc: 13 },
      complications: { every: 2 },
      rival: { name: 'Nyx', bonus: 4, targetKey: 'vault' },
    },
  },
  {
    id: 'esper-vault',
    name: 'Esper Vault',
    description: "A cybermancer's private archive, warded with techno-arcana: a Magnetic Seal, a System Lock, Programmed and Sensor Triggers, an illusion hiding the real vault and a negation lattice. Try Esper Sense, Lore, Black Hat, Lock Breaker and Unravel Effect.",
    specs: [
      ['gate', 'directory', 'entry', { name: 'Archive Gateway', tier: 1, content: 'Visitor portal. Footer: "Halcyon systems: all access logged."', ward: { kind: 'glyph', power: 'sensor-trigger', name: 'Sensor Trigger', level: 1, dc: 13, effect: 'alarm', school: 'forging' } }],
      ['notes', 'data', 'gate', { name: 'Apprentice Notes', tier: 1, content: 'Reminder: the archive seal answers to the name of the old station, Halcyon. Never touch the index without wiping it first.' }],
      ['archive', 'directory', 'gate', { name: 'Sealed Archive', tier: 2, ward: { kind: 'seal', power: 'magnetic-seal', name: 'Magnetic Seal', level: 2, dc: 15, bonus: 10, school: 'kinesis', password: 'Halcyon' } }],
      ['index', 'data', 'archive', { name: 'Archive Index', tier: 2, content: 'An index of esper research, most of it redacted.', ward: { kind: 'glyph', power: 'programmed-trigger', name: 'Programmed Trigger', level: 3, dc: 15, effect: 'damage', damage: '5d8', damageType: 'lightning', save: 'Dexterity', school: 'metaphase' } }],
      ['terminal', 'directory', 'archive', { name: 'Research Terminal', tier: 3, ward: { kind: 'seal', power: 'system-lock', name: 'System Lock', level: 3, dc: 17, replaceDc: true, school: 'clairsentient' } }],
      ['vault', 'data', 'terminal', { name: 'True Vault', tier: 3, content: 'Schematics for a neural implant that lets its wearer dive without a device.', ward: { kind: 'veil', power: 'illusory-design', name: 'Illusory Design', level: 3, dc: 15, school: 'metaphase' } }],
      ['decoy', 'data', 'terminal', { name: 'Backup Store', tier: 2, content: 'Backups of backups. Nothing of value.' }],
      ['core', 'root', 'vault', { name: 'Esper Core', tier: 4, ward: { kind: 'seal', power: 'negation-lattice', name: 'Negation lattice', level: 6, dc: 16, barrier: true, school: 'alteration', note: 'The lattice only yields to Unravel Effect at rank 6, or to a very good hacker with Black Hat.' } }],
      ['siren', 'alarm', 'gate', { name: 'Archive Alarm', tier: 2, variant: 'siren', guardKeys: ['archive'] }],
    ],
  },
];

/** What a network shows off, as short tags for the template list (worked out from the network itself). */
export function featureTags(enc: Encounter): string[] {
  const tags: string[] = [];
  const types = new Set(enc.nodes.map((n) => n.type));
  for (const t of ['security', 'threat', 'trace', 'wipe', 'lockout', 'alarm', 'feedback', 'shockgrid', 'fake-shell', 'control'] as const)
    if (types.has(t)) tags.push(t === 'control' ? 'Controls' : TYPE_LABEL[t]!);
  if (enc.nodes.some((n) => n.password)) tags.push('Passwords');
  if (enc.nodes.some((n) => n.puzzle)) tags.push('ICE puzzles');
  if (enc.nodes.some((n) => n.ward)) tags.push('Wards');
  if (enc.nodes.some((n) => n.extraParentIds?.length)) tags.push('Converging routes');
  if (enc.nodes.some((n) => n.hiddenRoutes?.length)) tags.push('Secret routes');
  if (enc.nodes.some((n) => n.requires?.length)) tags.push('Two keys');
  if (enc.nodes.some((n) => n.effects?.length)) tags.push('Control effects');
  if (enc.resecure) tags.push('Re-securing');
  if (enc.objectives?.length) tags.push('Objectives');
  if (enc.heatLimit) tags.push('Heat');
  if (enc.sweepRounds) tags.push('Sysadmin sweep');
  if (enc.planning) tags.push('Planning');
  if (enc.complications) tags.push('Complications');
  if (enc.timingBar) tags.push('Timing bar');
  if (enc.rival) tags.push('Rival hacker');
  return tags;
}
