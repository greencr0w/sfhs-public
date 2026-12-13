/**
 * Core data types. The engine core knows nothing about any game system:
 * everything game-specific (DCs, skills, wording) comes from a Ruleset.
 */
import type { Ward, WardState } from './arcana';

/** Node types the core understands. Stage 1 builds the first four; the rest are reserved. */
export const NODE_TYPES = [
  'entry',
  'directory',
  'data',
  'firewall',
  // Reserved for later stages (see build plan):
  'root',
  'control',
  'security',
  'threat',
  'skill',
  'alarm',
  'feedback',
  'shockgrid',
  'lockout',
  'wipe',
  'fake-shell',
  'reveal',
  'diagnose',
  'trace',
  'search',
] as const;
export type NodeType = (typeof NODE_TYPES)[number];

export type NodeCategory = 'network' | 'module' | 'countermeasure' | 'special';

export const NODE_CATEGORY: Record<NodeType, NodeCategory> = {
  entry: 'network',
  directory: 'network',
  firewall: 'network',
  root: 'network',
  data: 'module',
  control: 'module',
  security: 'module',
  skill: 'module',
  threat: 'countermeasure',
  alarm: 'countermeasure',
  feedback: 'countermeasure',
  shockgrid: 'countermeasure',
  lockout: 'countermeasure',
  wipe: 'countermeasure',
  'fake-shell': 'countermeasure',
  trace: 'countermeasure',
  reveal: 'special',
  diagnose: 'special',
  search: 'special',
};

export const isCountermeasure = (t: NodeType) => NODE_CATEGORY[t] === 'countermeasure';

/** When a countermeasure fires. */
export type TrapTrigger =
  /** A failed check against a node it guards. */
  | 'fail'
  /** A check against a node it guards fails by 5 or more. */
  | 'fail5'
  /** The network's failure count reaches the threshold. */
  | 'threshold'
  /** Only when the GM fires it. */
  | 'manual';

export const TRAP_TRIGGERS: TrapTrigger[] = ['fail', 'fail5', 'threshold', 'manual'];

export interface Position {
  x: number;
  y: number;
}

export interface NetNode {
  id: string;
  type: NodeType;
  name: string;
  /** 0 to 10. */
  tier: number;
  /** Replaces the tier DC when set. */
  customDc: number | null;
  /** Ruleset skill id used for the check, or null for the ruleset's default hack skill. */
  skill: string | null;
  /** Data node text, or a description for other nodes. Readable once unlocked. */
  content: string;
  /** Reserved for stage 2. Never sent to players. */
  password: string | null;
  /** Locked nodes need a successful check before they open. */
  locked: boolean;
  /** Discovered from the start of a session, without unlocking its parent. */
  visibleAtStart: boolean;
  /** Concealed: not discovered when its parent unlocks; only the GM (or later, Reveal/Search) can show it. */
  hidden: boolean;
  /** Countermeasures: whether it can fire. */
  armed: boolean;
  /** Countermeasures: nodes it guards. Empty means the nodes beside it (same parent) and its parent. */
  guards: string[];
  /** Countermeasures: when it fires. Null means the ruleset default for the type. */
  trigger: TrapTrigger | null;
  /**
   * Sub-kind. Control: generic, door, camera, turret, robot, ship.
   * Alarm: silent, siren, drone. Trace: located, crash, lockout, custom.
   */
  variant: string | null;
  /** Only found once the hacker has member rank (from a Security Daemon). */
  membersOnly: boolean;
  /** A puzzle (ICE minigame) that bars this node as well as, or instead of, the hack check. */
  puzzle?: Puzzle;
  /** Optional: a ward (seal, glyph or veil) laid on this node by an esper power: techno-arcana. See arcana.ts. */
  ward?: Ward;
  position: Position;
  /** Main parent. Only the entry node has none. */
  parentId: string | null;
  /**
   * More routes in: other parents this node also hangs off (converging routes).
   * The node is reachable once any one route is open. Omitted when empty.
   */
  extraParentIds?: string[];
  /** Secret back doors: extra routes (ids from extraParentIds) that don't count, and aren't shown, until found. */
  hiddenRoutes?: string[];
  /** Needs every listed node really open before it can be attempted (two keys). Missing or empty: no gate. */
  requires?: string[];
  /** Lockout only: 'section' freezes only the part of the network this lockout sits in. Unset: the whole terminal. */
  lockoutScope?: 'section';
  /** Control only: what operating it does to other nodes. */
  effects?: ControlEffect[];
}

export const CONTROL_EFFECT_KINDS = ['open', 'disarm', 'reveal', 'lock'] as const;
export type ControlEffectKind = (typeof CONTROL_EFFECT_KINDS)[number];
/** open: opens the node with no check. disarm: switches a countermeasure off. reveal: shows the node and any secret routes into it. lock: locks it again. */
export interface ControlEffect {
  kind: ControlEffectKind;
  nodeId: string;
}

export type PuzzleKind = 'portknock' | 'rotors' | 'passphrase' | 'routing' | 'firewall' | 'sweep' | 'packet' | 'ids' | 'matrix' | 'trace';
/**
 * and: the hack check and the puzzle are both needed.
 * or: either one opens the node.
 * hints: only the puzzle opens it; each successful check reveals part of the answer.
 * edge: the check still opens it; solving the puzzle first gives advantage (and maybe a bonus) on that check.
 */
export type PuzzleMode = 'and' | 'or' | 'hints' | 'edge';

export interface Puzzle {
  kind: PuzzleKind;
  mode: PuzzleMode;
  /** What players are told: a riddle, an intercepted cipher, a sticky note. */
  clue: string;
  /**
   * portknock: port indexes in order; rotors: each rotor's position 0-7; routing: relays 0-8 in hop order;
   * sweep: channels 0-39 in order; packet: each flag field 0-3; ids: each sensor threshold 1-5.
   */
  sequence?: number[];
  /** passphrase: the answer (case, spaces and punctuation are ignored). */
  answer?: string;
  /** firewall: the protocol each rule slot takes, in order. */
  rules?: string[];
  /** matrix: 25 cells (5 x 5, row by row), each a code index 0-5. */
  grid?: number[];
  /** matrix: code sequences to upload. The first is needed; each extra one is +1 on the check (edge mode). */
  targets?: number[][];
  /** matrix: how many cells can be picked. */
  buffer?: number;
  /** trace: number of signal lanes (4-8) and jumper columns (6-16) on the board. */
  lanes?: number;
  cols?: number;
  /** trace: the lane the signal enters on (0 = top). */
  start?: number;
  /** trace: board layout seed. */
  seed?: number;
  /** trace: seconds before the board reroutes (0 = it never does). */
  reroute?: number;
}

/** A pending edge on a check: advantage, disadvantage and/or a flat bonus, and where it came from. */
export interface Boost {
  advantage?: boolean;
  disadvantage?: boolean;
  bonus?: number;
  from: string;
}

/** Heist planning: scouting rolls before the run. */
export interface PlanningRules {
  /** Scouting checks the party gets. */
  rolls: number;
  /** DC of a scouting check. */
  dc: number;
}

export type IntelUse = 'reveal' | 'prep' | 'hint' | 'edge';
export const INTEL_USES: IntelUse[] = ['reveal', 'prep', 'hint', 'edge'];

export interface PlanningState {
  /** Planning until the GM starts the run. */
  active: boolean;
  rollsLeft: number;
  /** Intel earned and not yet spent. */
  intel: number;
}

/** Complications deck: random twists drawn during the run. */
export interface ComplicationRules {
  /** Draw automatically every this many rounds. 0: only when the GM draws. */
  every: number;
  /** Card ids in the deck. Empty or missing: every card. */
  cards?: string[];
}

export interface DeckState {
  /** Cards left to draw (reshuffled when empty). */
  pile: string[];
  drawn: { card: string; round: number; text: string }[];
}

/** Genesis Terminal: a rival hacker racing the party to a node. */
export interface RivalRules {
  name: string;
  /** Their check bonus. */
  bonus: number;
  /** The node they are after. Missing: the first objective's node, else the root node. */
  targetId?: string;
  /** Rounds before they start moving. */
  delay?: number;
}

export interface RivalState {
  /** Node they are in now. */
  at: string;
  /** Rounds they lose (counter-hacked). */
  stalled: number;
  /** They reached their target. */
  won: boolean;
  /** Successful counter-hacks so far (each makes the next one 1 harder). */
  knocks: number;
}

export interface RulesetRef {
  id: string;
  version: number;
}

export type SettingValue = number | boolean | string;

export interface Encounter {
  formatVersion: number;
  id: string;
  name: string;
  ruleset: RulesetRef;
  nodes: NetNode[];
  /** Per-encounter overrides of the ruleset's default settings. */
  settings: Record<string, SettingValue>;
  /** Failures across the network before countermeasures such as Lockout fire. */
  failureThreshold: number;
  /** Whether players can see the DC of discovered nodes. */
  showDcsToPlayers: boolean;
  createdAt: string;
  updatedAt: string;
  /** Short GM-facing description (templates). */
  description?: string;
  /** Show the step-by-step tutorial on the run screen. */
  tutorial?: boolean;
  /** What the hackers came to do. None set: gaining root access is the goal. */
  objectives?: Objective[];
  /** Whether every objective is needed ('all', the default) or any one ('any'). */
  objectiveMode?: 'all' | 'any';
  /** The run only counts once every hacker still connected has jacked out. */
  requireJackOut?: boolean;
  /** Shown to players when the goal is met: what they got, what happens next. */
  payload?: string;
  /** Heat: failed checks build it up; at this much the network goes on alert. 0 or unset: off. */
  heatLimit?: number;
  /** Sysadmin sweep: rounds from the start of the run until the admin checks the network. 0 or unset: off. */
  sweepRounds?: number;
  /** DC to distract the admin (Deception or Persuasion). Rises by 1 after each success. */
  sweepDc?: number;
  /** Re-securing: when the network goes on alert, the sysadmin locks the last node the hackers opened. */
  resecure?: boolean;
  /** Timing bar on hack checks: stop it in the sweet spot for advantage. Off unless set. */
  timingBar?: boolean;
  /** Heist planning before the run. Off unless set. */
  planning?: PlanningRules | null;
  /** Complications deck. Off unless set. */
  complications?: ComplicationRules | null;
  /** A rival hacker racing the party. Off unless set. */
  rival?: RivalRules | null;
}

export type ObjectiveKind = 'root' | 'open' | 'control' | 'gm';
export const OBJECTIVE_KINDS: ObjectiveKind[] = ['root', 'open', 'control', 'gm'];

/** One goal of the run. */
export interface Objective {
  id: string;
  /** root: gain root access. open: break into a node. control: operate a control node. gm: the GM ticks it. */
  kind: ObjectiveKind;
  nodeId?: string;
  /** What players read. Empty: made from the kind and the node's name. */
  label?: string;
  /** Players see "???" until it is done. */
  hidden?: boolean;
  /** What players get when this goal is done: loot, a lore dump, intel... */
  rewards?: Reward[];
}

export type RewardKind = 'loot' | 'lore' | 'intel' | 'note';
export const REWARD_KINDS: RewardKind[] = ['loot', 'lore', 'intel', 'note'];

/** One thing revealed when an objective is done. */
export interface Reward {
  kind: RewardKind;
  title?: string;
  text: string;
}

export type RollMode = 'normal' | 'advantage' | 'disadvantage';

/** A check as the hacker made it. Either rolled by the app or a total typed in. */
export interface CheckInput {
  /** Final total, after dice and bonus. */
  total: number;
  /** The d20 faces rolled, if the app rolled them (or the player entered them). */
  dice?: number[];
  mode: RollMode;
  bonus?: number;
  /** Hacker id who made the check. */
  actor?: string;
  /** Situation modifier ids that applied (ruleset-defined). */
  modifiers?: string[];
  /** Ask the server to roll (secret rolls): dice are rolled with `bonus` and `mode`, and `total` is ignored. */
  request?: boolean;
  /** Dynamic Hacking: how the lead tackles the node. Defaults to hack. */
  approach?: Approach;
}

/** Dynamic Hacking approaches: brute force, spoofing, or scanning. */
export type Approach = 'hack' | 'deceive' | 'process';
export const APPROACHES: Approach[] = ['hack', 'deceive', 'process'];

/** Optional class features (build plan: class options). */
export type HackerClass = 'cybermancer' | 'engineer';

export interface NodeState {
  discovered: boolean;
  unlocked: boolean;
  /** Countermeasure hacked or switched off. */
  disarmed?: boolean;
  /** Countermeasure has fired at least once. */
  fired?: boolean;
  /** Data erased by Purge Protocol. */
  erased?: boolean;
  /** The hacker is inside a Fake Shell decoy of this node (looks open, isn't). */
  decoy?: string;
  /** Threat deleted. */
  destroyed?: boolean;
  /** Puzzle solved. */
  puzzleSolved?: boolean;
  /** The check half of a "check and puzzle" node has been made. */
  checkPassed?: boolean;
  /** Hints earned toward the puzzle. */
  hints?: number;
  /** Wrong answers given. */
  puzzleTries?: number;
  /** The ward on this node, as players have dealt with it so far. */
  ward?: WardState;
  /** Control: operated at least once. */
  used?: boolean;
  /** An edge waiting for the next check on this node (edge puzzle, planning). */
  edge?: Boost;
  /** DC change from planning or complications. */
  dcMod?: number;
}

export type ConnectionType = 'basic' | 'shallow' | 'deep';
export type TimeMode = 'rounds' | 'seconds';
export type HackerStatus = 'connected' | 'crashed' | 'locked-out';

export type LogKind = 'info' | 'success' | 'failure' | 'warning' | 'gm';

export interface LogEntry {
  id: number;
  at: string;
  kind: LogKind;
  /** Machine-readable event type, for later stages and tests. */
  event: string;
  text: string;
  nodeId?: string;
  /** If true, only the GM sees this entry. */
  gmOnly?: boolean;
  /** Version without numbers, shown to players when the GM uses secret rolls. */
  publicText?: string;
}

export interface HackerState {
  id: string;
  name: string;
  /** Intelligence modifier, for CP. */
  intMod: number;
  proficiency: number;
  failures: number;
  cp: number;
  maxCp: number;
  /** Feedback infection: disadvantage on Computers checks until cleansed. */
  feedback: boolean;
  feedbackDc: number;
  status: HackerStatus;
  /** Dynamic Hacking: the lead makes the checks, supports assist. Unset means lead for the first hacker, support for the rest. */
  role?: 'lead' | 'support';
  /** Class options, when the network allows them. */
  cls?: HackerClass | null;
  /** One check per round (online rooms): when this hacker last made a check. */
  lastCheck?: { round: number; at: number };
}

export interface ThreatState {
  hostile: boolean;
  integrity: number;
  maxIntegrity: number;
  /** "Run threats at the table": HP the GM types in. */
  gmHp: number | null;
}

/** A countdown. In rounds mode `remaining` counts rounds; in seconds mode it counts seconds while paused, and `endsAt` is set while running. */
export interface Countdown {
  nodeId: string;
  unit: TimeMode;
  remaining: number;
  endsAt: number | null;
  paused: boolean;
}

export interface PurgeState extends Countdown {
  /** The hacker's one copy attempt has been used. */
  copyUsed: boolean;
}

/** A run of an encounter. Stored separately so playing never changes the design. */
export interface Session {
  formatVersion: number;
  encounterId: string;
  ruleset: RulesetRef;
  startedAt: string;
  nodes: Record<string, NodeState>;
  /** Failures across the whole network. */
  failures: number;
  hackers: Record<string, HackerState>;
  /** Root access: modules and countermeasures need no further checks. */
  root: boolean;
  rank: 'visitor' | 'member';
  /** Diagnose: players see every DC. */
  showAllDcs: boolean;
  /** Lockout: the terminal is frozen. */
  lockout: { nodeId: string } | null;
  threats: Record<string, ThreatState>;
  trace: Countdown | null;
  purge: PurgeState | null;
  /** Data nodes the hacker copied before a purge. */
  copied: string[];
  round: number;
  connection: ConnectionType;
  log: LogEntry[];
  nextLogId: number;
  /** Dynamic Hacking: DC reduction waiting for the lead's next check, from support hackers. */
  assist?: number;
  /** Objective ids done so far (they stay done even if a node is locked again). */
  objectivesDone?: string[];
  /** Set once the goal is met (and, if required, everyone has jacked out). */
  complete?: { at: string; round: number } | null;
  /** The GM took the completion back: objectives still tick, but only the GM can complete the run again. */
  reopened?: boolean;
  /** Heat built up by failed checks. */
  heat?: number;
  /** The network is on alert (heat limit reached or the sweep came round). */
  alert?: { at: string; cause: 'heat' | 'sweep' | 'gm' } | null;
  /** Sysadmin sweep countdown. */
  sweep?: SweepState | null;
  /** Heist planning, before the run starts. */
  planning?: PlanningState | null;
  /** Complications deck. */
  deck?: DeckState | null;
  /** An edge (or a snag) waiting for the next hack check, from a complication. */
  nextCheck?: Boost | null;
  rival?: RivalState | null;
  /** Secret routes found so far, as "parentId>childId". */
  routesFound?: string[];
  /** Nodes in the order they were opened (latest last), for re-securing. */
  openOrder?: string[];
  /** Passwords the hackers have used successfully, to try on other nodes. */
  knownPasswords?: string[];
}

/** The sysadmin's sweep: counts down from the start of the run; distractions buy time. */
export interface SweepState {
  unit: TimeMode;
  remaining: number;
  endsAt: number | null;
  paused: boolean;
  /** Successful distractions so far (each makes the next one 1 harder). */
  distractions: number;
}
