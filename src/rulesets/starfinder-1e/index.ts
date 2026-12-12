import { wardDc } from '../../engine/arcana';
import type { Ruleset, SkillDef, TierDef } from '../../engine/ruleset';
import { getSetting, tierDef } from '../../engine/ruleset';
import { daemonActive } from '../../engine/session';
import { NODE_TYPES } from '../../engine/types';
import type { CheckInput, Encounter, NetNode, Session } from '../../engine/types';
import { esperGenesis } from '../esper-genesis';

/**
 * Starfinder (first edition) ruleset, following the original Starfinder Hacking
 * Simulator: computer tiers 1 to 10 with DC 13 + 4 x tier (tier 0 is an
 * unsecured DC 10 terminal), root access at DC + 20, Security nodes that add
 * their tier to every other DC, and flat bonuses and penalties instead of
 * advantage. Rules are described in our own words; GMs should check numbers
 * against their own books. Unofficial fan content.
 */

const EXAMPLES = [
  'Unsecured terminal',
  'Personal comm unit',
  'Public kiosk network',
  'Small business server',
  'Corporate workstation',
  'Starship computer',
  'Police or corporate security',
  'Military base',
  'Megacorporation core',
  'Government archive',
  'Ancient AI core',
];

const TIERS: TierDef[] = EXAMPLES.map((example, tier) => ({
  tier,
  label: `Tier ${tier}`,
  example,
  dc: tier === 0 ? 10 : 13 + 4 * tier,
  // Root DC = node DC + 20 (tier 0: open to anyone).
  rootThreshold: tier === 0 ? 0 : 20,
}));

const SKILLS: SkillDef[] = [
  { id: 'acrobatics', name: 'Acrobatics', ability: 'Dex', icon: 'skill/acrobatics' },
  { id: 'athletics', name: 'Athletics', ability: 'Str', icon: 'skill/athletics' },
  { id: 'bluff', name: 'Bluff', ability: 'Cha', icon: 'skill/deception' },
  { id: 'computers', name: 'Computers', ability: 'Int', icon: 'skill/computers' },
  { id: 'culture', name: 'Culture', ability: 'Int', icon: 'skill/lore' },
  { id: 'diplomacy', name: 'Diplomacy', ability: 'Cha', icon: 'skill/persuasion' },
  { id: 'disguise', name: 'Disguise', ability: 'Cha', icon: 'skill/performance' },
  { id: 'engineering', name: 'Engineering', ability: 'Int', icon: 'skill/mechanics' },
  { id: 'intimidate', name: 'Intimidate', ability: 'Cha', icon: 'skill/intimidation' },
  { id: 'life-science', name: 'Life Science', ability: 'Int', icon: 'skill/xenobiology' },
  { id: 'medicine', name: 'Medicine', ability: 'Int', icon: 'skill/medicine' },
  { id: 'mysticism', name: 'Mysticism', ability: 'Wis', icon: 'skill/insight' },
  { id: 'perception', name: 'Perception', ability: 'Wis', icon: 'skill/perception' },
  { id: 'physical-science', name: 'Physical Science', ability: 'Int', icon: 'skill/astrophysics' },
  { id: 'piloting', name: 'Piloting', ability: 'Dex', icon: 'skill/survival' },
  { id: 'sense-motive', name: 'Sense Motive', ability: 'Wis', icon: 'skill/investigation' },
  { id: 'sleight-of-hand', name: 'Sleight of Hand', ability: 'Dex', icon: 'skill/sleight-of-hand' },
  { id: 'stealth', name: 'Stealth', ability: 'Dex', icon: 'skill/stealth' },
  { id: 'survival', name: 'Survival', ability: 'Wis', icon: 'skill/survival' },
];

/** Security nodes add their own tier to every other DC while active (the highest one counts). */
function securityBonus(node: NetNode, encounter: Encounter, session: Session | undefined): number {
  if (node.type === 'security') return 0;
  const active = session ? daemonActive(encounter, session) : encounter.nodes.some((n) => n.type === 'security');
  if (!active) return 0;
  const tiers = encounter.nodes.filter((n) => n.type === 'security' && (!session || !session.nodes[n.id]?.unlocked)).map((n) => n.tier);
  return tiers.length ? Math.max(...tiers) : 0;
}

const eg = esperGenesis;

export const starfinder1e: Ruleset = {
  id: 'starfinder-1e',
  version: 1,
  name: 'Starfinder (1st edition)',
  disclaimer:
    'Unofficial fan tool. Starfinder is a trademark of Paizo Inc.; this app is not published, endorsed or approved by Paizo. Rules are paraphrased; check numbers against your own books.',
  minTier: 0,
  maxTier: 10,
  tiers: TIERS,
  rollModes: false,
  proficiencyLabel: 'Ranks + bonuses',
  classNames: { cybermancer: 'Technomancer', engineer: 'Mechanic' },
  defaultCheck: 'Computers',
  defaultSkill: 'computers',
  skills: SKILLS,
  tools: [
    { id: 'hacking-kit', name: 'Hacking Kit', icon: 'skill/computers' },
    { id: 'engineering-tool-kit', name: 'Engineering Tool Kit', icon: 'skill/mechanics' },
  ],
  nodeTypes: [...NODE_TYPES],
  settings: [
    { key: 'firewallBonus', label: 'Firewall DC bonus', type: 'number', default: 2, help: 'Added to the tier DC of Firewall nodes. Not added to a custom DC.' },
    { key: 'rootByOverkill', label: 'Root by overkill', type: 'boolean', default: false, help: 'Beating a node\'s DC by 20 grants root access, as if the Root node were hacked.' },
    ...eg.settings.filter((s) => ['timeMode', 'realtimeRoundSeconds', 'purgeWarningRounds', 'traceRounds', 'traceSeconds'].includes(s.key)),
    { key: 'fakeShellSpotBonus', label: 'Fake Shell: DC bonus to spot the decoy', type: 'number', default: 5 },
    {
      key: 'connection',
      label: 'Default connection',
      type: 'string',
      default: 'basic',
      options: ['basic', 'shallow', 'deep'],
      optionLabels: { basic: 'Screen and keyboard', shallow: 'Datajack (neural link)', deep: 'Full immersion' },
      help: 'Only changes how harsh being forced out is.',
    },
    { key: 'deepDiveDamage', label: 'Full-immersion damage at 0 CP', type: 'boolean', default: false, help: 'Full immersion only: Will save or take 2d10 damage.' },
    { key: 'threatsAtTable', label: 'Run threats at the table', type: 'boolean', default: false, help: 'The app only shows Threats and tracks the HP you type in.' },
    ...eg.settings.filter((s) => ['dynamicHacking', 'assistDc', 'classOptions'].includes(s.key)).map((s) =>
      s.key === 'classOptions'
        ? { ...s, label: 'Class options (Mechanic, Technomancer)', help: 'Technomancers can spend a spell slot for +4 or to restore CP; Mechanics can bypass lockouts by hand and patch in physically.' }
        : s,
    ),
  ],
  defaultFailureThreshold: 3,
  terminology: {
    network: 'system',
    node: 'node',
    countermeasure: 'countermeasure',
    persona: 'persona',
    hacker: 'hacker',
    relay: 'infosphere',
  },
  messages: {
    ...eg.messages,
    sessionStart: (enc) => `Infosphere link established. Connected to ${enc.name}.`,
  },
  checks: {
    hack: 'Computers',
    spotDecoy: 'Computers',
    traceEvade: 'Computers or Bluff',
    threatAttack: 'Computers',
    threatEvade: 'Bluff',
    threatProcess: 'Perception or Computers',
    lockoutBypass: 'Engineering',
    cleanse: 'Computers',
    purgeCopy: 'Computers',
    deceive: 'Bluff or Computers',
    process: 'Perception or Computers',
    assist: 'Aid another (any helpful skill), DC 10',
  },
  phrases: {
    ...eg.phrases,
    feedback: 'FEEDBACK: {name} uploads a virus. {hacker} takes a −2 penalty to Computers checks until it is purged (DC {dc}).',
    feedbackCleansed: '{hacker} purges the virus.',
    feedbackStill: '{hacker} fails to purge the virus.',
    shockgrid: 'SHOCK GRID: {name} electrifies the room. DC {dc} Reflex save for half of {damage} electricity damage ({dice}).',
    lockout: 'LOCKOUT: {name} locks the system. No one can access it until the lockout is bypassed.',
    purgeWarning: 'WIPE: {name} will delete every data module in {time}. One attempt to copy files out.',
    purgeExecuted: 'WIPE COMPLETE: {count} data modules deleted. {copied} copied file(s) survive on your device.',
    memberRank: '{name} bypassed. The security bonus is gone.',
    cpZero: "{hacker}'s persona is out of CP and is forced out of the system.",
    diveCrashBasic: '{hacker} is forced out and cannot reconnect for {wait}.',
    diveCrashShallow: '{hacker} is forced out through the datajack: DC 15 Fortitude save or staggered for 1 round. No reconnecting for {wait}.',
    diveCrashDeep: '{hacker} is forced out of full immersion: DC 15 Will save or stunned for 1 round and fatigued. No reconnecting for {wait}.',
    deepDiveDamage: '{hacker} makes a DC 15 Will save or takes {damage} damage.',
  },
  modifiers(enc) {
    const opts = getSetting<boolean>(starfinder1e, enc, 'classOptions');
    return [
      { id: 'credentials', label: 'Valid credentials or password hint', dc: -5, mode: null },
      { id: 'port', label: 'Direct physical access', dc: -2, mode: null },
      { id: 'kit', label: 'Hacking kit (+2)', dc: -2, mode: null },
      { id: 'rushing', label: 'Hacking in a single round', dc: 5, mode: null },
      { id: 'relay', label: 'Remote, through a weak infosphere link', dc: 2, mode: null },
      { id: 'feedback', label: 'Virus active (−2)', dc: 2, mode: null },
      ...(opts
        ? [
            { id: 'cybermancer', label: 'Technomancer: spend a spell slot (+4)', dc: -4, mode: null },
            { id: 'engineer', label: 'Mechanic: patched in physically', dc: -2, mode: null },
          ]
        : []),
    ];
  },
  defaultTrigger: eg.defaultTrigger,
  tierDc: (tier) => tierDef(starfinder1e, tier).dc,
  overkillThreshold: (tier) => tierDef(starfinder1e, tier).rootThreshold,
  threatStats: (tier) => ({
    integrity: Math.ceil(1 + tier / 3),
    dc: tierDef(starfinder1e, tier).dc,
    damageDice: Math.max(1, Math.ceil(tier / 2)),
  }),
  shockgridDice: (tier) => Math.max(2, 2 * tier),
  maxCp: (intMod, ranks) => Math.max(1, 10 + 2 * intMod + ranks),
  arcana: {
    magic: 'magic',
    level: 'level',
    detect: 'Detect Magic',
    dispel: 'Dispel Magic',
    dispelAbility: 'caster level',
    open: 'Knock',
    findCheck: 'Perception',
    identifyCheck: 'Mysticism',
    unravelCheck: 'Mysticism',
    presets: [
      { power: 'mystic-seal', kind: 'seal', name: 'Mystic seal', level: 2, bonus: 10, school: 'abjuration', help: 'Homebrew: DC +10 while it holds. Dispel Magic ends it; its password quiets it.' },
      { power: 'rune-trap', kind: 'glyph', name: 'Rune trap', level: 3, effect: 'damage', damage: '5d8', damageType: 'electricity', save: 'Reflex', school: 'abjuration', help: 'A magical trap that goes off when the node opens. Perception finds it; Mysticism disables it.' },
      { power: 'holographic-image', kind: 'veil', name: 'Holographic image', level: 3, school: 'illusion', help: 'An illusion hides the node. Perception on the node before it sees through it.' },
    ],
  },
  connections: {
    basic: { label: 'Screen and keyboard', crash: 'Forced out; no reconnecting for a while.' },
    shallow: { label: 'Datajack (neural link)', crash: 'Fortitude save or staggered for 1 round.' },
    deep: { label: 'Full immersion', crash: 'Will save or stunned for 1 round and fatigued.' },
  },
  nodeDc(node, { encounter, session }) {
    if (node.customDc != null) return wardDc(node, session, node.customDc + securityBonus(node, encounter, session));
    const t = tierDef(starfinder1e, node.tier);
    let dc = t.dc;
    if (node.type === 'firewall') dc += getSetting<number>(starfinder1e, encounter, 'firewallBonus');
    if (node.type === 'root') dc += t.rootThreshold;
    return wardDc(node, session, dc + securityBonus(node, encounter, session));
  },
  resolveCheck(check: CheckInput, dc: number) {
    const margin = check.total - dc;
    return { dc, total: check.total, success: margin >= 0, margin };
  },
  // No advantage in Starfinder: one d20, always.
  totalFromDice(dice, bonus) {
    if (dice.length === 0) throw new Error('No dice rolled');
    return dice[0]! + bonus;
  },
  diceForMode() {
    return 1;
  },
};
