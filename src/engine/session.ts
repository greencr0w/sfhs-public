import { childrenOf, entryNode, getNode, isSecretRoute, parentsOf, routeKey } from './encounter';
import { rollDice } from './dice';
import type { Rng } from './dice';
import { getSetting, phrase } from './ruleset';
import { EDGE_TRIES, checkAnswer, matrixUploads, maxHints, traceEpoch } from './puzzle';
import { COMPLICATIONS } from './complications';
import { arcanaOf, dispelDc, identifyDc, parseDice, veiled, wardActive, wardBars, wardKnown, wardState, wordMatches } from './arcana';
import type { WardPurpose, WardState } from './arcana';
import type { CheckResult, PhraseKey, Ruleset } from './ruleset';
import { NODE_CATEGORY, isCountermeasure } from './types';
import type {
  Boost,
  ControlEffect,
  NodeType,
  CheckInput,
  IntelUse,
  ConnectionType,
  Countdown,
  Encounter,
  HackerState,
  LogEntry,
  LogKind,
  NetNode,
  NodeState,
  Session,
  ThreatState,
  TimeMode,
  Objective,
  SweepState,
  TrapTrigger,
} from './types';

export const SESSION_FORMAT_VERSION = 2;

/** Options for actions that roll dice or read the clock. Injected so tests are deterministic. */
export interface Opts {
  rng?: Rng;
  now?: number;
}

// ---------------------------------------------------------------- helpers

function clone(session: Session): Session {
  return structuredClone(session);
}

function pushLog(
  session: Session,
  kind: LogKind,
  event: string,
  text: string,
  extra: Partial<Pick<LogEntry, 'nodeId' | 'gmOnly'>> = {},
): void {
  session.log.push({ id: session.nextLogId++, at: new Date().toISOString(), kind, event, text, ...extra });
}

function say(
  s: Session,
  rs: Ruleset,
  kind: LogKind,
  key: PhraseKey,
  vars: Record<string, string | number> = {},
  extra: Partial<Pick<LogEntry, 'nodeId' | 'gmOnly'>> = {},
) {
  pushLog(s, kind, key, phrase(rs, key, vars), extra);
}

export function nodeState(session: Session, id: string): NodeState {
  return session.nodes[id] ?? { discovered: false, unlocked: false };
}

function st(session: Session, node: NetNode): NodeState {
  return (session.nodes[node.id] ??= { discovered: false, unlocked: !node.locked });
}

/** Open for real (a Fake Shell decoy looks open but is not). */
export function isOpen(session: Session, id: string): boolean {
  const n = nodeState(session, id);
  return n.unlocked && !n.decoy;
}

/** Routes in that count right now: every parent except secret back doors not yet found. */
export function liveParents(node: NetNode | undefined, session: Session): string[] {
  if (!node) return [];
  return parentsOf(node).filter((p) => !isSecretRoute(node, p) || !!session.routesFound?.includes(routeKey(p, node.id)));
}

/** Children reached from this node by a route that counts right now. */
function liveChildren(enc: Encounter, id: string, session: Session): NetNode[] {
  return childrenOf(enc, id).filter((c) => liveParents(c, session).includes(id));
}

/** Marks secret routes found; returns how many were new. */
function findRoutes(s: Session, node: NetNode, only?: string): number {
  let n = 0;
  for (const p of node.hiddenRoutes ?? []) {
    if (!isSecretRoute(node, p) || (only && p !== only)) continue;
    const key = routeKey(p, node.id);
    if (s.routesFound?.includes(key)) continue;
    (s.routesFound ??= []).push(key);
    n++;
  }
  return n;
}

function canBeFound(node: NetNode, session: Session): boolean {
  return !node.membersOnly || session.rank === 'member';
}

/** Concealed nodes are only found by Reveal, Search or the GM. A Fake Shell is always concealed. */
function concealed(node: NetNode): boolean {
  return node.hidden || node.type === 'fake-shell';
}

function triggerOf(rs: Ruleset, node: NetNode): TrapTrigger {
  return node.trigger ?? rs.defaultTrigger[node.type] ?? 'fail';
}

/** Ids a countermeasure guards: its list, or else its parent(s) and the nodes beside it. */
export function guardedIds(enc: Encounter, trap: NetNode): string[] {
  if (trap.guards.length) return trap.guards;
  const out = new Set<string>();
  for (const p of parentsOf(trap)) {
    out.add(p);
    for (const n of childrenOf(enc, p)) if (n.id !== trap.id) out.add(n.id);
  }
  return [...out];
}

function isLive(session: Session, trap: NetNode): boolean {
  return trap.armed && !nodeState(session, trap.id).disarmed;
}

function trapsGuarding(enc: Encounter, session: Session, nodeId: string): NetNode[] {
  return enc.nodes.filter((t) => isCountermeasure(t.type) && isLive(session, t) && guardedIds(enc, t).includes(nodeId));
}

function setting<T extends number | boolean | string>(rs: Ruleset, enc: Encounter, key: string): T {
  return getSetting<T>(rs, enc, key);
}

/** A setting some rulesets may not define. */
export function optionalSetting<T extends number | boolean | string>(rs: Ruleset, enc: Encounter, key: string, fallback: T): T {
  if (key in enc.settings) return enc.settings[key] as T;
  const def = rs.settings.find((x) => x.key === key);
  return def ? (def.default as T) : fallback;
}

/** Dynamic Hacking (optional module): a lead hacker, support hackers, three approaches and CP loss from countermeasures. */
export function dynamicHacking(rs: Ruleset, enc: Encounter): boolean {
  return !!optionalSetting(rs, enc, 'dynamicHacking', false);
}

export function classOptions(rs: Ruleset, enc: Encounter): boolean {
  return !!optionalSetting(rs, enc, 'classOptions', false);
}

/** The lead hacker: whoever is marked lead, else the first hacker. */
export function leadId(session: Session): string | undefined {
  const hs = Object.values(session.hackers);
  return (hs.find((h) => h.role === 'lead') ?? hs.find((h) => h.role !== 'support'))?.id;
}

export function isSupport(session: Session, hackerId: string | undefined): boolean {
  return !!hackerId && hackerId !== leadId(session);
}

/** Dynamic Hacking: at half CP or less, hacking checks are 2 harder. */
export function lowCpPenalty(rs: Ruleset, enc: Encounter, session: Session, actor?: string): number {
  if (!dynamicHacking(rs, enc)) return 0;
  const h = hackerFor(session, actor);
  return h && h.maxCp > 0 && h.cp * 2 <= h.maxCp ? 2 : 0;
}

function timeMode(rs: Ruleset, enc: Encounter): TimeMode {
  return setting<string>(rs, enc, 'timeMode') === 'seconds' ? 'seconds' : 'rounds';
}

/**
 * One check per round: has this hacker already made their check? In rounds mode
 * the GM's "Next round" frees them; in real-time mode a round's worth of seconds does.
 * Returns the milliseconds left to wait (rounds mode: Infinity), or 0 if they may act.
 */
export function checkWait(enc: Encounter, session: Session, rs: Ruleset, hackerId: string, now: number): number {
  const last = session.hackers[hackerId]?.lastCheck;
  if (!last) return 0;
  if (timeMode(rs, enc) === 'rounds') return last.round === session.round ? Infinity : 0;
  return Math.max(0, last.at + roundSeconds(rs, enc) * 1000 - now);
}

function roundSeconds(rs: Ruleset, enc: Encounter): number {
  return setting<number>(rs, enc, 'realtimeRoundSeconds');
}

export function makeHacker(rs: Ruleset, id: string, name: string, intMod = 3, proficiency = 2): HackerState {
  const maxCp = rs.maxCp(intMod, proficiency);
  return { id, name, intMod, proficiency, failures: 0, cp: maxCp, maxCp, feedback: false, feedbackDc: 0, status: 'connected' };
}

function hackerFor(session: Session, actor?: string): HackerState | undefined {
  if (actor && session.hackers[actor]) return session.hackers[actor];
  return Object.values(session.hackers)[0];
}

function threatState(rs: Ruleset, node: NetNode): ThreatState {
  const stats = rs.threatStats(node.tier);
  return { hostile: false, integrity: stats.integrity, maxIntegrity: stats.integrity, gmHp: null };
}

function modifierDc(rs: Ruleset, enc: Encounter, check: CheckInput): number {
  if (!check.modifiers?.length) return 0;
  const mods = rs.modifiers(enc);
  // Each modifier counts once, however many times it is listed.
  return [...new Set(check.modifiers)].reduce((sum, id) => sum + (mods.find((m) => m.id === id)?.dc ?? 0), 0);
}

/** The DC for a check against a node, including situation modifiers. */
export function checkDc(enc: Encounter, session: Session, rs: Ruleset, node: NetNode, check?: CheckInput, extra = 0): number {
  return nodeDcNow(enc, session, rs, node) + (check ? modifierDc(rs, enc, check) : 0) + extra;
}

/** A node's DC now: the ruleset's DC plus any change from planning or complications. */
export function nodeDcNow(enc: Encounter, session: Session, rs: Ruleset, node: NetNode): number {
  return rs.nodeDc(node, { encounter: enc, session }) + (nodeState(session, node.id).dcMod ?? 0);
}

/**
 * Discovers findable children of a node, continuing through children that are
 * really open. Returns the newly discovered nodes.
 */
function cascadeDiscover(enc: Encounter, session: Session, fromId: string): NetNode[] {
  const found: NetNode[] = [];
  const queue = [fromId];
  const seen = new Set<string>();
  while (queue.length) {
    const id = queue.shift()!;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const child of liveChildren(enc, id, session)) {
      if (concealed(child) || veiled(child, session) || !canBeFound(child, session)) continue;
      const cs = st(session, child);
      if (!cs.discovered) {
        cs.discovered = true;
        found.push(child);
      }
      if (cs.unlocked && !cs.decoy) queue.push(child.id);
    }
  }
  return found;
}

function discoverFromAllOpen(enc: Encounter, session: Session): NetNode[] {
  const found: NetNode[] = [];
  for (const n of enc.nodes) {
    const ns = nodeState(session, n.id);
    if (ns.discovered && ns.unlocked && !ns.decoy) found.push(...cascadeDiscover(enc, session, n.id));
  }
  return found;
}

function logDiscovered(s: Session, rs: Ruleset, nodes: NetNode[]) {
  for (const d of nodes) pushLog(s, 'info', 'discovered', rs.messages.discovered(d), { nodeId: d.id });
}

/**
 * True if some route from Entry to the node is really open, so the hacker can
 * reach it. With one parent that means every ancestor is open; where routes
 * converge, any one open route will do.
 */
export function pathOpen(enc: Encounter, session: Session, nodeId: string): boolean {
  const memo = new Map<string, boolean>();
  const reach = (id: string): boolean => {
    const known = memo.get(id);
    if (known !== undefined) return known;
    memo.set(id, false); // guards against loops in a broken file
    const node = getNode(enc, id);
    const parents = liveParents(node, session);
    const ok = node?.parentId == null || parents.some((p) => isOpen(session, p) && reach(p));
    memo.set(id, ok);
    return ok;
  };
  return reach(nodeId);
}

/** A Security Daemon is active while any armed daemon is not hacked. */
export function daemonActive(enc: Encounter, session: Session): boolean {
  return enc.nodes.some((n) => n.type === 'security' && !isOpen(session, n.id) && !nodeState(session, n.id).disarmed);
}

// ---------------------------------------------------------------- session start

export function startSession(enc: Encounter, ruleset: Ruleset, now = new Date()): Session {
  if (enc.ruleset.id !== ruleset.id) {
    throw new Error(`Encounter uses ruleset ${enc.ruleset.id}, not ${ruleset.id}`);
  }
  const connection = setting<string>(ruleset, enc, 'connection') as ConnectionType;
  const session: Session = {
    formatVersion: SESSION_FORMAT_VERSION,
    encounterId: enc.id,
    ruleset: { ...enc.ruleset },
    startedAt: now.toISOString(),
    nodes: {},
    failures: 0,
    hackers: { h1: makeHacker(ruleset, 'h1', 'Hacker') },
    root: false,
    rank: 'visitor',
    showAllDcs: false,
    lockout: null,
    threats: {},
    trace: null,
    purge: null,
    copied: [],
    round: 1,
    connection: ['basic', 'shallow', 'deep'].includes(connection) ? connection : 'basic',
    log: [],
    nextLogId: 1,
  };
  for (const n of enc.nodes) {
    session.nodes[n.id] = {
      discovered: n.type === 'entry' || (n.visibleAtStart && !concealed(n) && !veiled(n, undefined) && !n.membersOnly),
      unlocked: n.type === 'entry' || !n.locked,
    };
    if (n.type === 'threat') session.threats[n.id] = threatState(ruleset, n);
  }
  const planning = planningRules(enc);
  if (planning) session.planning = { active: true, rollsLeft: planning.rolls, intel: 0 };
  else startSweep(enc, session, ruleset, now.getTime());
  if (enc.complications) session.deck = { pile: deckCards(enc), drawn: [] };
  const rival = rivalPath(enc);
  if (rival) session.rival = { at: rival[0]!, stalled: 0, won: false, knocks: 0 };
  pushLog(session, 'info', 'session-start', ruleset.messages.sessionStart(enc));
  if (planning) pushLog(session, 'info', 'planning-start', `PLANNING: before the run, the crew may make ${planning.rolls} scouting check${planning.rolls === 1 ? '' : 's'} (DC ${planning.dc}) to gather intel. The GM starts the run.`);
  discoverFromAllOpen(enc, session);
  return session;
}

// ---------------------------------------------------------------- hacking

export type AttemptBlock =
  | 'unknown-node'
  | 'not-discovered'
  | 'already-open'
  | 'parent-locked'
  | 'requires-open'
  | 'locked-out'
  | 'disconnected'
  | 'threat'
  | 'destroyed'
  | 'puzzle'
  | 'planning'
  | 'warded';

/** Why a node can't be hacked right now, or null if it can. */
export function attemptBlock(enc: Encounter, session: Session, nodeId: string, actor?: string): AttemptBlock | null {
  const node = getNode(enc, nodeId);
  if (!node) return 'unknown-node';
  const ns = nodeState(session, nodeId);
  if (!ns.discovered) return 'not-discovered';
  if (ns.destroyed || ns.erased) return 'destroyed';
  if (ns.unlocked) return 'already-open';
  if (session.planning?.active) return 'planning';
  if (node.type === 'threat') return 'threat';
  if (!pathOpen(enc, session, nodeId)) return 'parent-locked';
  if ((node.requires ?? []).some((r) => !isOpen(session, r))) return 'requires-open';
  if (lockedOut(enc, session, nodeId)) return 'locked-out';
  const h = hackerFor(session, actor);
  if (h && h.status !== 'connected') return 'disconnected';
  if (puzzleWaiting(node, ns)) return 'puzzle';
  if (wardBars(node, session)) return 'warded';
  return null;
}

/**
 * True if a Lockout freezes hacking on this node. A whole-terminal lockout
 * freezes everything; a section lockout only the nodes below its parent(s).
 */
export function lockedOut(enc: Encounter, session: Session, nodeId: string): boolean {
  if (!session.lockout) return false;
  const trap = getNode(enc, session.lockout.nodeId);
  if (!trap || trap.lockoutScope !== 'section') return true;
  return lockoutSection(enc, trap).has(nodeId);
}

/** Nodes a section lockout freezes: everything below the lockout's parent(s). */
export function lockoutSection(enc: Encounter, trap: NetNode): Set<string> {
  const out = new Set<string>();
  const queue = [...parentsOf(trap)];
  while (queue.length) {
    const id = queue.shift()!;
    for (const c of childrenOf(enc, id)) {
      if (out.has(c.id)) continue;
      out.add(c.id);
      queue.push(c.id);
    }
  }
  return out;
}

/**
 * A puzzle still barring the node, so the check has nothing left to do: the
 * check half is done ("and"), or every hint has been given ("hints").
 */
function puzzleWaiting(node: NetNode, ns: NodeState): boolean {
  const p = node.puzzle;
  if (!p || ns.puzzleSolved || p.mode === 'or' || p.mode === 'edge') return false;
  if (p.mode === 'and') return !!ns.checkPassed;
  return (ns.hints ?? 0) >= maxHints(p);
}

/** True when a successful check on this node goes to the puzzle instead of opening it. */
function puzzleGates(node: NetNode, ns: NodeState): boolean {
  return !!node.puzzle && node.puzzle.mode !== 'or' && node.puzzle.mode !== 'edge' && !ns.puzzleSolved;
}

export interface HackOutcome {
  session: Session;
  result: CheckResult;
  discovered: NetNode[];
  thresholdReached: boolean;
}

/** Things that happen when a node opens (by check, password, root or the GM). */
function onUnlock(enc: Encounter, s: Session, rs: Ruleset, node: NetNode): NetNode[] {
  const ns = st(s, node);
  ns.discovered = true;
  ns.unlocked = true;
  delete ns.decoy;
  s.openOrder = [...(s.openOrder ?? []).filter((id) => id !== node.id), node.id];
  // A trigger (glyph) goes off as the node it guards opens.
  if (node.ward?.kind === 'glyph' && wardActive(node, s)) fireGlyph(enc, s, rs, node, undefined, {});
  const found: NetNode[] = [];
  if (isCountermeasure(node.type)) {
    ns.disarmed = true;
    say(s, rs, 'success', 'disarmed', { name: node.name }, { nodeId: node.id });
    if (s.trace?.nodeId === node.id) s.trace = null;
    if (s.purge?.nodeId === node.id) s.purge = null;
    if (s.lockout?.nodeId === node.id) s.lockout = null;
  }
  switch (node.type) {
    case 'root':
      if (!s.root) {
        s.root = true;
        say(s, rs, 'success', 'rootAccess', { name: node.name }, { nodeId: node.id });
      }
      break;
    case 'security':
      if (s.rank !== 'member') {
        s.rank = 'member';
        say(s, rs, 'success', 'memberRank', { name: node.name }, { nodeId: node.id });
        found.push(...discoverFromAllOpen(enc, s));
      }
      break;
    case 'reveal': {
      for (const n of enc.nodes) {
        if (n.hidden && canBeFound(n, s) && !nodeState(s, n.id).discovered) {
          st(s, n).discovered = true;
          found.push(n);
        }
      }
      say(s, rs, 'success', 'reveal', { count: found.length }, { nodeId: node.id });
      const routes = enc.nodes.reduce((sum, n) => sum + findRoutes(s, n), 0);
      if (routes) {
        pushLog(s, 'success', 'routes-found', `Reveal also maps ${routes} secret route${routes === 1 ? '' : 's'} between nodes.`, { nodeId: node.id });
        found.push(...discoverFromAllOpen(enc, s));
      }
      break;
    }
    case 'diagnose':
      s.showAllDcs = true;
      say(s, rs, 'success', 'diagnose', {}, { nodeId: node.id });
      break;
  }
  found.push(...cascadeDiscover(enc, s, node.id));
  return found;
}

function recordFailure(s: Session, actor?: string) {
  s.failures += 1;
  const h = hackerFor(s, actor);
  if (h) h.failures += 1;
}

/** Resolves a hack attempt against one node. Pure: returns a new session. */
export function attemptHack(
  enc: Encounter,
  session: Session,
  rs: Ruleset,
  nodeId: string,
  check: CheckInput,
  opts: Opts = {},
): HackOutcome {
  const block = attemptBlock(enc, session, nodeId, check.actor);
  if (block) throw new Error(`Cannot hack ${nodeId}: ${block}`);
  const node = getNode(enc, nodeId)!;
  const s = clone(session);
  const dyn = dynamicHacking(rs, enc);
  const approach = dyn ? (check.approach ?? 'hack') : 'hack';
  const actor = hackerFor(s, check.actor)?.id;
  if (dyn && isSupport(s, actor)) throw new Error('Support hackers assist the lead; only the lead hacks nodes');
  const assist = dyn ? (s.assist ?? 0) : 0;
  const dc = checkDc(enc, session, rs, node, check, lowCpPenalty(rs, enc, s, actor) - assist);
  if (assist) s.assist = 0;
  const result = rs.resolveCheck(check, dc);
  let discovered: NetNode[] = [];
  let thresholdReached = false;
  const boosts = consumeBoosts(s, node);
  if (boosts) pushLog(s, 'info', 'edge-used', `EDGE: ${boosts} on this check.`, { nodeId });

  if (approach === 'process') return processNode(enc, s, node, result, actor, opts);
  if (result.success && puzzleGates(node, nodeState(s, nodeId))) return puzzleProgress(s, node, result);

  if (result.success) {
    const shell =
      !s.root && result.margin < 5 ? trapsGuarding(enc, s, nodeId).find((t) => t.type === 'fake-shell') : undefined;
    pushLog(s, 'success', 'hack-success', rs.messages.hackSuccess(node, result), { nodeId });
    s.log.at(-1)!.publicText = phrase(rs, 'secretSuccess', { name: node.name });
    if (shell) {
      // The hacker thinks they are in. They are in a decoy.
      const ns = st(s, node);
      ns.unlocked = true;
      ns.decoy = shell.id;
      st(s, shell).fired = true;
      say(s, rs, 'gm', 'fakeShellGm', { name: node.name, shell: shell.name }, { nodeId, gmOnly: true });
    } else {
      discovered = onUnlock(enc, s, rs, node);
      logDiscovered(s, rs, discovered);
      const threshold = rs.overkillThreshold(node.tier);
      if (
        approach === 'hack' &&
        !s.root &&
        node.type !== 'root' &&
        threshold > 0 &&
        result.margin >= threshold &&
        setting<boolean>(rs, enc, 'rootByOverkill')
      ) {
        s.root = true;
        say(s, rs, 'success', 'rootOverkill', { name: node.name, margin: result.margin }, { nodeId });
        s.log.at(-1)!.publicText = phrase(rs, 'rootAccess', { name: node.name });
      }
    }
  } else {
    recordFailure(s, actor);
    pushLog(s, 'failure', 'hack-failure', rs.messages.hackFailure(node, result), { nodeId });
    s.log.at(-1)!.publicText = phrase(rs, 'secretFailure', { name: node.name });
    if (!s.root) {
      for (const trap of trapsGuarding(enc, s, nodeId)) {
        const trig = triggerOf(rs, trap);
        // Deceive: spoofed credentials slip past countermeasures unless the check fails badly.
        const fails = approach === 'deceive' ? result.margin <= -5 && (trig === 'fail' || trig === 'fail5') : trig === 'fail' || (trig === 'fail5' && result.margin <= -5);
        if (fails) fireTrap(enc, s, rs, trap, actor, opts);
      }
      if (node.type === 'security' && result.margin <= -5) {
        for (const alarm of enc.nodes.filter((n) => n.type === 'alarm' && isLive(s, n))) fireTrap(enc, s, rs, alarm, actor, opts);
      }
    }
    if (s.failures === enc.failureThreshold) {
      thresholdReached = true;
      pushLog(s, 'warning', 'failure-threshold', rs.messages.failureThreshold(s.failures, enc.failureThreshold));
      if (!s.root) {
        for (const trap of enc.nodes.filter((t) => isCountermeasure(t.type) && isLive(s, t) && triggerOf(rs, t) === 'threshold')) {
          fireTrap(enc, s, rs, trap, actor, opts);
        }
      }
    }
    // Spoofed credentials stay quiet unless the check fails badly.
    const heat = approach === 'deceive' ? (result.margin <= -5 ? 1 : 0) : result.margin <= -5 ? 2 : 1;
    addHeat(enc, s, rs, heat, opts);
  }
  return { session: s, result, discovered, thresholdReached };
}

const PUZZLE_NAMES: Record<string, string> = {
  matrix: 'code matrix',
  trace: 'signal trace',
  portknock: 'port knock',
  rotors: 'cipher rotors',
  passphrase: 'passphrase',
  routing: 'packet routing',
  firewall: 'firewall rules',
  sweep: 'signal sweep',
  packet: 'packet filter',
  ids: 'intrusion detector',
};

/** A wrong answer that is loud: it sets off countermeasures that only fire on bad failures. */
const LOUD_PUZZLES = new Set(['routing', 'ids']);

/** A successful check on a node whose puzzle it doesn't simply open: the check half is done, or a hint. */
function puzzleProgress(s: Session, node: NetNode, result: CheckResult): HackOutcome {
  const p = node.puzzle!;
  const ns = st(s, node);
  const what = PUZZLE_NAMES[p.kind] ?? 'puzzle';
  if (p.mode === 'and') {
    ns.checkPassed = true;
    pushLog(s, 'success', 'puzzle-check', `BREACH: ${node.name} accepts the intrusion, but its ${what} still blocks the way. ${result.total} vs DC ${result.dc}.`, { nodeId: node.id });
    s.log.at(-1)!.publicText = `BREACH: ${node.name} accepts the intrusion, but its ${what} still blocks the way.`;
  } else {
    ns.hints = Math.min(maxHints(p), (ns.hints ?? 0) + 1);
    const done = ns.hints >= maxHints(p);
    pushLog(
      s,
      'success',
      'puzzle-hint',
      `ANALYSIS: ${node.name} leaks part of its ${what} (${ns.hints} of ${maxHints(p)}).${done ? ' Nothing more to learn by probing.' : ''} ${result.total} vs DC ${result.dc}.`,
      { nodeId: node.id },
    );
    s.log.at(-1)!.publicText = `ANALYSIS: ${node.name} leaks part of its ${what}.`;
  }
  return { session: s, result, discovered: [], thresholdReached: false };
}

/** Answer a node's puzzle. Right: it may open the node. Wrong: a failure, and bad routing lashes back. */
export function solvePuzzle(enc: Encounter, session: Session, rs: Ruleset, nodeId: string, answer: unknown, actor?: string, opts: Opts = {}): Session {
  const node = getNode(enc, nodeId);
  const p = node?.puzzle;
  if (!node || !p) throw new Error('That node has no puzzle');
  const ns0 = nodeState(session, nodeId);
  if (ns0.puzzleSolved) throw new Error('Already solved');
  const block = attemptBlock(enc, session, nodeId, actor);
  if (block && block !== 'puzzle') throw new Error(`Cannot attempt ${node.name}: ${block}`);
  const s = clone(session);
  const ns = st(s, node);
  const what = PUZZLE_NAMES[p.kind] ?? 'puzzle';
  const who = hackerFor(s, actor);
  const epoch = traceEpoch(p, (opts.now ?? Date.now()) - Date.parse(s.startedAt));
  if (p.mode === 'edge') return solveForEdge(s, node, answer, epoch, who?.name);
  if (checkAnswer(p, answer, { epoch })) {
    ns.puzzleSolved = true;
    const opens = p.mode !== 'and' || !!ns.checkPassed;
    pushLog(s, 'success', 'puzzle-solved', opens ? `ACCEPTED: the ${what} checks out. ${node.name} opens.` : `ACCEPTED: the ${what} checks out. Now break ${node.name} itself.`, { nodeId });
    if (opens) logDiscovered(s, rs, onUnlock(enc, s, rs, node));
    return s;
  }
  ns.puzzleTries = (ns.puzzleTries ?? 0) + 1;
  recordFailure(s, who?.id);
  pushLog(s, 'failure', 'puzzle-wrong', p.kind === 'ids' ? `IDS TRIPPED: a sensor on ${node.name} flags the intrusion.` : `REJECTED: wrong ${what} on ${node.name}.`, { nodeId });
  if (p.kind === 'routing' && who && who.maxCp > 0) {
    const dice = Math.max(1, rs.threatStats(node.tier).damageDice);
    const dmg = rollDice(dice, 6, opts.rng).reduce((a, b) => a + b, 0);
    who.cp = Math.max(0, who.cp - dmg);
    pushLog(s, 'failure', 'puzzle-backlash', `ICE BACKLASH: the misrouted packet bounces into ${who.name}: ${dmg} CP (${who.cp}/${who.maxCp}).`, { nodeId });
    if (who.cp === 0) {
      say(s, rs, 'failure', 'cpZero', { hacker: who.name });
      diveCrash(enc, s, rs, who, true, opts);
    }
  }
  if (!s.root) {
    for (const trap of trapsGuarding(enc, s, nodeId)) {
      const trig = triggerOf(rs, trap);
      // A bad route or a tripped IDS is a loud failure, like missing a check by 5.
      if (trig === 'fail' || (trig === 'fail5' && LOUD_PUZZLES.has(p.kind))) fireTrap(enc, s, rs, trap, who?.id, opts);
    }
  }
  if (s.failures === enc.failureThreshold) {
    pushLog(s, 'warning', 'failure-threshold', rs.messages.failureThreshold(s.failures, enc.failureThreshold));
    if (!s.root) {
      for (const trap of enc.nodes.filter((t) => isCountermeasure(t.type) && isLive(s, t) && triggerOf(rs, t) === 'threshold')) {
        fireTrap(enc, s, rs, trap, who?.id, opts);
      }
    }
  }
  addHeat(enc, s, rs, LOUD_PUZZLES.has(p.kind) ? 2 : 1, opts);
  return s;
}

/**
 * Dynamic Hacking "Process": scan a node instead of opening it. Success shows
 * the countermeasures guarding it and restores a little CP; failure counts as a
 * failure but sets nothing off.
 */
function processNode(enc: Encounter, s: Session, node: NetNode, result: CheckResult, actor: string | undefined, opts: Opts): HackOutcome {
  const h = hackerFor(s, actor);
  if (result.success) {
    const traps = enc.nodes.filter((t) => isCountermeasure(t.type) && guardedIds(enc, t).includes(node.id) && !nodeState(s, t.id).destroyed);
    const found = traps.filter((t) => !nodeState(s, t.id).discovered);
    for (const t of found) st(s, t).discovered = true;
    const heal = h ? Math.min(h.maxCp - h.cp, rollDice(1, 4, opts.rng)[0]!) : 0;
    if (h) h.cp += heal;
    pushLog(
      s,
      'success',
      'process-success',
      `SCAN: ${node.name}. ${traps.length ? `Guarded by ${traps.map((t) => t.name).join(', ')}.` : 'No countermeasures guard it.'}${heal > 0 && h ? ` ${h.name} restores ${heal} CP.` : ''}`,
      { nodeId: node.id },
    );
    s.log.at(-1)!.publicText = `SCAN: ${node.name}. ${found.length ? `${found.length} countermeasure(s) found.` : 'Scan complete.'}`;
    return { session: s, result, discovered: found, thresholdReached: false };
  }
  recordFailure(s, actor);
  pushLog(s, 'failure', 'process-failure', `SCAN FAILED: ${node.name}. ${result.total} vs DC ${result.dc}.`, { nodeId: node.id });
  s.log.at(-1)!.publicText = `SCAN FAILED: ${node.name}.`;
  return { session: s, result, discovered: [], thresholdReached: false };
}

/** Dynamic Hacking: a support hacker helps; success makes the lead's next check easier. */
export function assistLead(enc: Encounter, session: Session, rs: Ruleset, check: CheckInput): { session: Session; result: CheckResult } {
  if (!dynamicHacking(rs, enc)) throw new Error('Dynamic Hacking is off for this network');
  const s = clone(session);
  const h = activeHacker(s, check.actor);
  const lead = s.hackers[leadId(s) ?? '']!;
  if (h.id === lead?.id) throw new Error('The lead hacker cannot assist themselves');
  const result = rs.resolveCheck(check, optionalSetting<number>(rs, enc, 'assistDc', 10));
  if (result.success) {
    s.assist = Math.min(4, (s.assist ?? 0) + 2);
    pushLog(s, 'success', 'assist', `${h.name} assists ${lead?.name ?? 'the lead'}: their next check is DC −${s.assist}.`);
  } else pushLog(s, 'info', 'assist-fail', `${h.name} tries to help but can't find an opening.`);
  return { session: s, result };
}

/** Dynamic Hacking: countermeasures cost the hacker CP. 0 CP ejects them. */
function countermeasureCp(enc: Encounter, s: Session, rs: Ruleset, trap: NetNode, h: HackerState | undefined, opts: Opts) {
  if (!h || h.status !== 'connected' || !dynamicHacking(rs, enc) || trap.type === 'fake-shell' || trap.type === 'threat') return;
  // A silent alarm must stay silent: CP damage would tell the hacker it fired.
  if (trap.type === 'alarm' && (trap.variant ?? 'silent') === 'silent') return;
  const dmg = rollDice(rs.threatStats(trap.tier).damageDice, 6, opts.rng).reduce((a, b) => a + b, 0);
  h.cp = Math.max(0, h.cp - dmg);
  pushLog(s, 'failure', 'cm-damage', `${trap.name} hits ${h.name}'s persona for ${dmg} CP (${h.cp}/${h.maxCp}).`, { nodeId: trap.id });
  if (h.cp === 0) {
    say(s, rs, 'failure', 'cpZero', { hacker: h.name });
    diveCrash(enc, s, rs, h, true, opts);
  }
}

/** Class options. Cybermancer: spend a talent slot to restore CP. */
export function talentRestore(enc: Encounter, session: Session, rs: Ruleset, actor: string | undefined, opts: Opts = {}): Session {
  if (!classOptions(rs, enc)) throw new Error('Class options are off for this network');
  const s = clone(session);
  const h = activeHacker(s, actor);
  if (h.cls !== 'cybermancer') throw new Error('Only a Cybermancer can do that');
  const heal = Math.max(1, rollDice(1, 8, opts.rng)[0]! + h.intMod);
  h.cp = Math.min(h.maxCp, h.cp + heal);
  pushLog(s, 'success', 'talentRestore', `${h.name} spends a talent slot and restores ${heal} CP (${h.cp}/${h.maxCp}).`);
  return s;
}

/** Class options. Engineer: bypass a hardware lockout by hand, without a check. */
export function engineerBypass(enc: Encounter, session: Session, rs: Ruleset, actor: string | undefined): Session {
  if (!classOptions(rs, enc)) throw new Error('Class options are off for this network');
  if (!session.lockout) throw new Error('No lockout');
  const s = clone(session);
  const h = hackerFor(s, actor);
  if (h?.cls !== 'engineer') throw new Error('Only an Engineer can do that');
  s.lockout = null;
  pushLog(s, 'success', 'engineerBypass', `${h.name} opens the casing and bypasses the lockout by hand.`);
  return s;
}

/** Root access: open a module or countermeasure without a check. */
export function rootOpen(enc: Encounter, session: Session, rs: Ruleset, nodeId: string): Session {
  const node = getNode(enc, nodeId);
  if (!node) throw new Error(`No node ${nodeId}`);
  if (!session.root) throw new Error('No root access');
  const cat = NODE_CATEGORY[node.type];
  if (cat !== 'module' && cat !== 'countermeasure' && cat !== 'special') throw new Error('Root does not open network nodes');
  if (node.type === 'threat') throw new Error('Threats must be fought');
  const block = attemptBlock(enc, session, nodeId);
  if (block && block !== 'locked-out' && block !== 'puzzle') throw new Error(`Cannot open ${nodeId}: ${block}`);
  const s = clone(session);
  say(s, rs, 'success', 'rootOpen', { name: node.name }, { nodeId });
  logDiscovered(s, rs, onUnlock(enc, s, rs, node));
  return s;
}

/** Root can skip the check on this node. */
export function canRootOpen(enc: Encounter, session: Session, nodeId: string): boolean {
  const node = getNode(enc, nodeId);
  if (!node || !session.root || node.type === 'threat') return false;
  const cat = NODE_CATEGORY[node.type];
  if (cat === 'network') return false;
  const block = attemptBlock(enc, session, nodeId);
  return block === null || block === 'locked-out' || block === 'puzzle' || block === 'requires-open';
}

export function enterPassword(enc: Encounter, session: Session, rs: Ruleset, nodeId: string, text: string, actor?: string): Session {
  const block = attemptBlock(enc, session, nodeId, actor);
  if (block && block !== 'puzzle') throw new Error(`Cannot enter a password on ${nodeId}: ${block}`);
  const node = getNode(enc, nodeId)!;
  const s = clone(session);
  const ok = !!node.password && node.password.trim().toLowerCase() === text.trim().toLowerCase();
  if (ok) {
    const word = text.trim();
    if (!(s.knownPasswords ?? []).some((k) => k.toLowerCase() === word.toLowerCase())) s.knownPasswords = [...(s.knownPasswords ?? []), word].slice(-20);
    say(s, rs, 'success', 'passwordOk', { name: node.name }, { nodeId });
    logDiscovered(s, rs, onUnlock(enc, s, rs, node));
  } else {
    say(s, rs, 'failure', 'passwordBad', { name: node.name }, { nodeId });
  }
  return s;
}

/** Check whether an open node is a Fake Shell decoy. Players only learn the truth on a success against a decoy. */
export function spotDecoy(enc: Encounter, session: Session, rs: Ruleset, nodeId: string, check: CheckInput): { session: Session; result: CheckResult } {
  const node = getNode(enc, nodeId);
  if (!node) throw new Error(`No node ${nodeId}`);
  const ns = nodeState(session, nodeId);
  if (!ns.unlocked) throw new Error('Only open nodes can be scanned');
  const s = clone(session);
  const dc = checkDc(enc, session, rs, node, check, setting<number>(rs, enc, 'fakeShellSpotBonus'));
  const result = rs.resolveCheck(check, dc);
  if (ns.decoy && result.success) {
    const n2 = st(s, node);
    n2.unlocked = false;
    delete n2.decoy;
    say(s, rs, 'warning', 'decoySpotted', { name: node.name }, { nodeId });
  } else {
    say(s, rs, 'info', 'decoyMissed', { name: node.name }, { nodeId });
  }
  return { session: s, result };
}

// ---------------------------------------------------------------- countermeasures

function startCountdown(rs: Ruleset, enc: Encounter, nodeId: string, rounds: number, seconds: number, now: number): Countdown {
  const unit = timeMode(rs, enc);
  const remaining = unit === 'rounds' ? rounds : seconds;
  return { nodeId, unit, remaining, endsAt: unit === 'seconds' ? now + remaining * 1000 : null, paused: false };
}

function remainingText(c: Countdown, now: number): string {
  const n = c.unit === 'seconds' && c.endsAt !== null ? Math.max(0, Math.ceil((c.endsAt - now) / 1000)) : c.remaining;
  return c.unit === 'rounds' ? `${n} round${n === 1 ? '' : 's'}` : `${n} seconds`;
}

/** Fires one countermeasure. Mutates the (already cloned) session. */
function fireTrap(enc: Encounter, s: Session, rs: Ruleset, trap: NetNode, actor: string | undefined, opts: Opts) {
  const rng = opts.rng;
  const now = opts.now ?? Date.now();
  const ns = st(s, trap);
  ns.fired = true;
  const silent = trap.type === 'alarm' && (trap.variant ?? 'silent') === 'silent';
  if (!silent && !ns.discovered) ns.discovered = true;
  const vars = { name: trap.name };
  const h = hackerFor(s, actor);
  switch (trap.type) {
    case 'alarm': {
      const v = trap.variant ?? 'silent';
      if (v === 'silent') say(s, rs, 'gm', 'alarmSilent', vars, { nodeId: trap.id, gmOnly: true });
      else say(s, rs, 'warning', v === 'drone' ? 'alarmDrone' : 'alarmSiren', vars, { nodeId: trap.id });
      break;
    }
    case 'feedback':
      if (h) {
        h.feedback = true;
        h.feedbackDc = rs.tierDc(trap.tier);
        say(s, rs, 'failure', 'feedback', { ...vars, hacker: h.name, dc: h.feedbackDc }, { nodeId: trap.id });
      }
      break;
    case 'shockgrid': {
      const dice = rs.shockgridDice(trap.tier);
      const rolls = rollDice(dice, 6, rng);
      const dmg = rolls.reduce((a, b) => a + b, 0);
      const dc = rs.nodeDc(trap, { encounter: enc, session: s });
      say(s, rs, 'failure', 'shockgrid', { ...vars, dc, dice: `${dice}d6`, damage: dmg }, { nodeId: trap.id });
      break;
    }
    case 'lockout':
      s.lockout = { nodeId: trap.id };
      say(s, rs, 'failure', 'lockout', vars, { nodeId: trap.id });
      break;
    case 'wipe':
      if (!s.purge) {
        s.purge = {
          ...startCountdown(rs, enc, trap.id, setting<number>(rs, enc, 'purgeWarningRounds'), roundSeconds(rs, enc) * setting<number>(rs, enc, 'purgeWarningRounds'), now),
          copyUsed: false,
        };
        say(s, rs, 'warning', 'purgeWarning', { ...vars, time: remainingText(s.purge, now) }, { nodeId: trap.id });
      }
      break;
    case 'trace':
      if (!s.trace) {
        s.trace = startCountdown(rs, enc, trap.id, setting<number>(rs, enc, 'traceRounds'), setting<number>(rs, enc, 'traceSeconds'), now);
        say(s, rs, 'warning', 'traceStart', { ...vars, time: remainingText(s.trace, now) }, { nodeId: trap.id });
      }
      break;
    case 'threat': {
      const t = (s.threats[trap.id] ??= threatState(rs, trap));
      if (!t.hostile && !ns.destroyed) {
        t.hostile = true;
        say(s, rs, 'warning', 'threatHostile', { ...vars, integrity: t.integrity, dc: rs.nodeDc(trap, { encounter: enc, session: s }) }, { nodeId: trap.id });
      }
      break;
    }
    case 'fake-shell':
      // Fake Shells act on narrow successes, not failures.
      break;
  }
  if (actor) countermeasureCp(enc, s, rs, trap, h, opts);
}

/** GM: fire a countermeasure now. */
export function gmFireTrap(enc: Encounter, session: Session, rs: Ruleset, trapId: string, opts: Opts = {}): Session {
  const trap = getNode(enc, trapId);
  if (!trap || !isCountermeasure(trap.type)) throw new Error('Not a countermeasure');
  const s = clone(session);
  say(s, rs, 'gm', 'triggeredByGm', { name: trap.name }, { nodeId: trapId, gmOnly: true });
  fireTrap(enc, s, rs, trap, undefined, opts);
  return s;
}

/** GM: arm or disarm a countermeasure for this session. */
export function gmSetArmed(enc: Encounter, session: Session, trapId: string, armed: boolean): Session {
  const trap = getNode(enc, trapId);
  if (!trap || !isCountermeasure(trap.type)) throw new Error('Not a countermeasure');
  const s = clone(session);
  st(s, trap).disarmed = !armed;
  return s;
}

export function lockoutBypass(enc: Encounter, session: Session, rs: Ruleset, check: CheckInput): { session: Session; result: CheckResult } {
  if (!session.lockout) throw new Error('No lockout');
  const node = getNode(enc, session.lockout.nodeId)!;
  const s = clone(session);
  const result = rs.resolveCheck(check, checkDc(enc, session, rs, node, check));
  if (result.success) {
    s.lockout = null;
    say(s, rs, 'success', 'lockoutBypassed', { name: node.name, check: rs.checks.lockoutBypass });
  } else say(s, rs, 'failure', 'lockoutHeld', { name: node.name });
  return { session: s, result };
}

export function gmClearLockout(session: Session, rs: Ruleset): Session {
  const s = clone(session);
  s.lockout = null;
  say(s, rs, 'gm', 'lockoutCleared');
  return s;
}

export function cleanseFeedback(session: Session, rs: Ruleset, check: CheckInput): { session: Session; result: CheckResult } {
  const s = clone(session);
  const h = hackerFor(s, check.actor);
  if (!h?.feedback) throw new Error('No feedback to cleanse');
  const result = rs.resolveCheck(check, h.feedbackDc);
  if (result.success) {
    h.feedback = false;
    say(s, rs, 'success', 'feedbackCleansed', { hacker: h.name });
  } else say(s, rs, 'failure', 'feedbackStill', { hacker: h.name });
  return { session: s, result };
}

// ---------------------------------------------------------------- purge protocol

function executePurge(enc: Encounter, s: Session, rs: Ruleset) {
  let count = 0;
  for (const n of enc.nodes) {
    if (n.type === 'data' && !nodeState(s, n.id).erased) {
      st(s, n).erased = true;
      count++;
    }
  }
  const nodeId = s.purge?.nodeId;
  const purgeNode = nodeId ? getNode(enc, nodeId) : undefined;
  s.purge = null;
  if (purgeNode) countermeasureCp(enc, s, rs, purgeNode, s.hackers[leadId(s) ?? ''], {});
  say(s, rs, 'failure', 'purgeExecuted', { count, copied: s.copied.length }, nodeId ? { nodeId } : {});
}

/** The hacker's one chance to copy files before the purge. */
export function purgeCopy(
  enc: Encounter,
  session: Session,
  rs: Ruleset,
  nodeIds: string[],
  check: CheckInput,
): { session: Session; result: CheckResult; copied: string[] } {
  if (!session.purge) throw new Error('No purge in progress');
  if (session.purge.copyUsed) throw new Error('The copy attempt has been used');
  const trap = getNode(enc, session.purge.nodeId)!;
  const s = clone(session);
  s.purge!.copyUsed = true;
  const result = rs.resolveCheck(check, checkDc(enc, session, rs, trap, check));
  const valid = [...new Set(nodeIds)].filter((id) => {
    const n = getNode(enc, id);
    const ns = nodeState(s, id);
    return n?.type === 'data' && ns.unlocked && !ns.decoy && !ns.erased && !s.copied.includes(id);
  });
  let copied: string[] = [];
  if (result.success) {
    copied = valid.slice(0, result.margin >= 5 ? 2 : 1);
    s.copied.push(...copied);
    say(s, rs, 'success', 'purgeCopy', { files: copied.map((id) => getNode(enc, id)!.name).join(', ') || 'nothing' });
  } else say(s, rs, 'failure', 'purgeCopyFail');
  return { session: s, result, copied };
}

export function gmExecutePurge(enc: Encounter, session: Session, rs: Ruleset): Session {
  const s = clone(session);
  executePurge(enc, s, rs);
  return s;
}

export function gmCancelPurge(session: Session, rs: Ruleset): Session {
  const s = clone(session);
  s.purge = null;
  say(s, rs, 'gm', 'purgeCancelled');
  return s;
}

export function gmRestoreData(session: Session, rs: Ruleset): Session {
  const s = clone(session);
  for (const ns of Object.values(s.nodes)) delete ns.erased;
  say(s, rs, 'gm', 'dataRestored');
  return s;
}

// ---------------------------------------------------------------- trace

function traceFinal(enc: Encounter, s: Session, rs: Ruleset, opts: Opts) {
  const trace = s.trace;
  if (!trace) return;
  const node = getNode(enc, trace.nodeId)!;
  s.trace = null;
  countermeasureCp(enc, s, rs, node, s.hackers[leadId(s) ?? ''], opts);
  const effect = node.variant ?? 'located';
  if (effect === 'crash') {
    for (const h of Object.values(s.hackers)) if (h.status === 'connected') diveCrash(enc, s, rs, h, false, opts);
  } else if (effect === 'lockout') {
    for (const h of Object.values(s.hackers)) h.status = 'locked-out';
    say(s, rs, 'failure', 'traceLockout', { name: node.name }, { nodeId: node.id });
  } else if (effect === 'custom') {
    pushLog(s, 'failure', 'traceCustom', node.content || `${node.name} completes.`, { nodeId: node.id });
  } else {
    say(s, rs, 'failure', 'traceLocated', { name: node.name }, { nodeId: node.id });
  }
}

/** Fight the trace: success adds time, failing by 5 or more loses time. */
export function traceAction(enc: Encounter, session: Session, rs: Ruleset, check: CheckInput, opts: Opts = {}): { session: Session; result: CheckResult } {
  if (!session.trace) throw new Error('No trace running');
  const node = getNode(enc, session.trace.nodeId)!;
  const s = clone(session);
  const now = opts.now ?? Date.now();
  const result = rs.resolveCheck(check, checkDc(enc, session, rs, node, check));
  const delta = result.success ? (result.margin >= 5 ? 2 : 1) : result.margin <= -5 ? -1 : 0;
  const t = s.trace!;
  const amount = t.unit === 'rounds' ? delta : delta * roundSeconds(rs, enc);
  if (t.unit === 'seconds' && t.endsAt !== null) t.endsAt += amount * 1000;
  else t.remaining += amount;
  const time = remainingText(t, now);
  if (delta > 0) say(s, rs, 'success', 'traceGain', { name: node.name, time });
  else if (delta < 0) say(s, rs, 'failure', 'traceSlip', { name: node.name, time });
  else say(s, rs, 'info', 'traceHold', { name: node.name, time });
  const left = t.unit === 'seconds' && t.endsAt !== null ? t.endsAt - now : t.remaining;
  if (left <= 0) traceFinal(enc, s, rs, opts);
  return { session: s, result };
}

/** Disconnect: stops the trace, but the hacker is locked out of the network. */
export function disconnect(session: Session, rs: Ruleset, actor?: string): Session {
  const s = clone(session);
  s.trace = null;
  const h = hackerFor(s, actor);
  if (h) {
    h.status = 'locked-out';
    say(s, rs, 'warning', 'disconnect', { hacker: h.name });
  }
  return s;
}

export function gmStopTrace(session: Session, rs: Ruleset): Session {
  const s = clone(session);
  s.trace = null;
  say(s, rs, 'gm', 'traceStopped');
  return s;
}

/** Pause or resume a countdown. */
export function setPaused(session: Session, which: 'trace' | 'purge' | 'sweep', paused: boolean, now = Date.now()): Session {
  const s = clone(session);
  const c = s[which];
  if (!c || c.paused === paused) return session;
  if (c.unit === 'seconds') {
    if (paused && c.endsAt !== null) {
      c.remaining = Math.max(0, Math.ceil((c.endsAt - now) / 1000));
      c.endsAt = null;
    } else if (!paused) c.endsAt = now + c.remaining * 1000;
  }
  c.paused = paused;
  return s;
}

/** Real-time mode: fire anything whose time has run out. Returns the same object if nothing changed. */
export function tick(enc: Encounter, session: Session, rs: Ruleset, opts: Opts = {}): Session {
  const now = opts.now ?? Date.now();
  const due = (c: Countdown | null) => !!c && c.unit === 'seconds' && !c.paused && c.endsAt !== null && c.endsAt <= now;
  const sweepDue = (w: SweepState | null | undefined) => !!w && w.unit === 'seconds' && !w.paused && w.endsAt !== null && w.endsAt <= now;
  if (!due(session.trace) && !due(session.purge) && !sweepDue(session.sweep)) return session;
  const s = clone(session);
  if (due(s.trace)) traceFinal(enc, s, rs, opts);
  if (due(s.purge)) executePurge(enc, s, rs);
  if (sweepDue(s.sweep)) raiseAlert(enc, s, rs, 'sweep', opts);
  return s;
}

/** Combat rounds: advance one round. Round-based trace and purge count down. */
export function nextRound(enc: Encounter, session: Session, rs: Ruleset, opts: Opts = {}): Session {
  if (session.planning?.active) throw new Error('The run has not started yet');
  const s = clone(session);
  s.round += 1;
  say(s, rs, 'info', 'newRound', { round: s.round });
  rivalTurn(enc, s, rs, opts);
  const every = Math.floor(enc.complications?.every ?? 0);
  if (every > 0 && (s.round - 1) % every === 0 && !s.complete) drawComplication(enc, s, rs, opts);
  if (s.trace && s.trace.unit === 'rounds' && !s.trace.paused) {
    s.trace.remaining -= 1;
    const node = getNode(enc, s.trace.nodeId)!;
    if (s.trace.remaining <= 0) traceFinal(enc, s, rs, opts);
    else say(s, rs, 'warning', 'traceTick', { name: node.name, time: remainingText(s.trace, 0) });
  }
  if (s.purge && s.purge.unit === 'rounds' && !s.purge.paused) {
    s.purge.remaining -= 1;
    if (s.purge.remaining <= 0) executePurge(enc, s, rs);
  }
  if (s.sweep && s.sweep.unit === 'rounds' && !s.sweep.paused) {
    s.sweep.remaining -= 1;
    if (s.sweep.remaining <= 0) raiseAlert(enc, s, rs, 'sweep', opts);
    else if (s.sweep.remaining <= 2) pushLog(s, 'warning', 'sweep-near', `SYSADMIN: a sweep of the network starts in ${sweepText(s.sweep, 0)}.`);
  }
  return s;
}

// ---------------------------------------------------------------- threats, CP and dive crash

function diveCrash(enc: Encounter, s: Session, rs: Ruleset, h: HackerState, byThreat: boolean, opts: Opts) {
  h.status = 'crashed';
  const key: PhraseKey = s.connection === 'deep' ? 'diveCrashDeep' : s.connection === 'shallow' ? 'diveCrashShallow' : 'diveCrashBasic';
  say(s, rs, 'failure', key, { hacker: h.name, wait: byThreat ? '1 hour' : '1 minute' });
  if (byThreat && s.connection === 'deep' && setting<boolean>(rs, enc, 'deepDiveDamage')) {
    const rolls = rollDice(2, 10, opts.rng);
    say(s, rs, 'failure', 'deepDiveDamage', { hacker: h.name, damage: rolls[0]! + rolls[1]! });
  }
}

function damageCp(enc: Encounter, s: Session, rs: Ruleset, h: HackerState, threat: NetNode, opts: Opts) {
  const dice = rs.threatStats(threat.tier).damageDice;
  const dmg = rollDice(dice, 6, opts.rng).reduce((a, b) => a + b, 0);
  h.cp = Math.max(0, h.cp - dmg);
  say(s, rs, 'failure', 'threatHit', { name: threat.name, hacker: h.name, damage: dmg, cp: h.cp, maxCp: h.maxCp }, { nodeId: threat.id });
  if (h.cp === 0) {
    say(s, rs, 'failure', 'cpZero', { hacker: h.name });
    diveCrash(enc, s, rs, h, true, opts);
  }
}

function hostileThreat(enc: Encounter, session: Session, threatId: string): NetNode {
  const node = getNode(enc, threatId);
  if (!node || node.type !== 'threat') throw new Error('Not a threat');
  if (!session.threats[threatId]?.hostile || nodeState(session, threatId).destroyed) throw new Error('That threat is not hostile');
  return node;
}

function activeHacker(s: Session, actor?: string): HackerState {
  const h = hackerFor(s, actor);
  if (!h) throw new Error('No hacker');
  if (h.status !== 'connected') throw new Error(`${h.name} is not connected`);
  return h;
}

export type ThreatAction = 'attack' | 'evade' | 'process';

/** One round's action against a hostile Threat. */
export function threatAction(
  enc: Encounter,
  session: Session,
  rs: Ruleset,
  threatId: string,
  action: ThreatAction,
  check: CheckInput,
  opts: Opts = {},
): { session: Session; result: CheckResult } {
  const node = hostileThreat(enc, session, threatId);
  const s = clone(session);
  const h = activeHacker(s, check.actor);
  const t = s.threats[threatId]!;
  const result = rs.resolveCheck(check, checkDc(enc, session, rs, node, check));
  if (action === 'attack') {
    if (result.success) {
      t.integrity = Math.max(0, t.integrity - (result.margin >= 5 ? 2 : 1));
      if (t.integrity === 0) {
        t.hostile = false;
        st(s, node).destroyed = true;
        say(s, rs, 'success', 'threatDeleted', { name: node.name }, { nodeId: threatId });
      } else say(s, rs, 'success', 'threatMiss', { name: node.name, integrity: t.integrity, max: t.maxIntegrity }, { nodeId: threatId });
    } else damageCp(enc, s, rs, h, node, opts);
  } else if (action === 'evade') {
    if (result.success) say(s, rs, 'info', 'threatEvaded', { name: node.name, hacker: h.name }, { nodeId: threatId });
    else damageCp(enc, s, rs, h, node, opts);
  } else {
    if (result.success) {
      const heal = rollDice(1, 6, opts.rng)[0]! + h.intMod;
      h.cp = Math.min(h.maxCp, h.cp + Math.max(0, heal));
      say(s, rs, 'success', 'threatProcess', { hacker: h.name, amount: Math.max(0, heal), cp: h.cp, maxCp: h.maxCp }, { nodeId: threatId });
    } else say(s, rs, 'info', 'threatEvaded', { name: node.name, hacker: h.name }, { nodeId: threatId });
  }
  return { session: s, result };
}

/** A support hacker helps: the next attack has advantage. */
export function threatHelp(enc: Encounter, session: Session, rs: Ruleset, threatId: string, helperName: string): Session {
  const node = hostileThreat(enc, session, threatId);
  const s = clone(session);
  say(s, rs, 'info', 'threatHelp', { name: node.name, hacker: helperName }, { nodeId: threatId });
  return s;
}

export function gmSetThreat(enc: Encounter, session: Session, rs: Ruleset, threatId: string, patch: Partial<ThreatState>): Session {
  const node = getNode(enc, threatId);
  if (!node || node.type !== 'threat') throw new Error('Not a threat');
  const s = clone(session);
  const t = (s.threats[threatId] ??= threatState(rs, node));
  Object.assign(t, patch);
  if (patch.hostile) {
    st(s, node).discovered = true;
    delete st(s, node).destroyed;
    if (t.integrity <= 0) t.integrity = t.maxIntegrity;
    say(s, rs, 'warning', 'threatHostile', { name: node.name, integrity: t.integrity, dc: rs.nodeDc(node, { encounter: enc, session: s }) }, { nodeId: threatId });
  }
  return s;
}

// ---------------------------------------------------------------- modules and specials

export function useControl(enc: Encounter, session: Session, rs: Ruleset, nodeId: string, actor?: string): Session {
  const node = getNode(enc, nodeId);
  if (!node || node.type !== 'control') throw new Error('Not a control');
  const ns = nodeState(session, nodeId);
  if (!ns.unlocked) throw new Error('Control is locked');
  const s = clone(session);
  const h = hackerFor(s, actor);
  if (!ns.decoy) st(s, node).used = true;
  say(s, rs, 'success', 'controlUsed', { name: node.name, hacker: h?.name ?? 'Hacker', effect: ns.decoy ? 'Command accepted.' : node.content || 'Command accepted.' }, { nodeId });
  if (ns.decoy) pushLog(s, 'gm', 'decoy-control', `Decoy: ${node.name} did nothing.`, { nodeId, gmOnly: true });
  else for (const e of node.effects ?? []) applyEffect(enc, s, rs, node, e);
  return s;
}

/** One effect of a control on another node. */
function applyEffect(enc: Encounter, s: Session, rs: Ruleset, control: NetNode, e: ControlEffect) {
  const target = getNode(enc, e.nodeId);
  if (!target || target.id === control.id) return;
  const ts = st(s, target);
  switch (e.kind) {
    case 'open':
      if (isOpen(s, target.id) || target.type === 'threat') return;
      pushLog(s, 'success', 'effect-open', `${control.name}: ${target.name} opens.`, { nodeId: target.id });
      logDiscovered(s, rs, onUnlock(enc, s, rs, target));
      return;
    case 'disarm':
      if (!isCountermeasure(target.type) || ts.disarmed) return;
      ts.disarmed = true;
      if (s.trace?.nodeId === target.id) s.trace = null;
      if (s.purge?.nodeId === target.id) s.purge = null;
      if (s.lockout?.nodeId === target.id) s.lockout = null;
      pushLog(s, 'success', 'effect-disarm', `${control.name}: ${ts.discovered ? target.name : 'a countermeasure'} goes offline.`, { nodeId: target.id });
      return;
    case 'reveal': {
      const before = ts.discovered;
      ts.discovered = true;
      const routes = findRoutes(s, target);
      if (!before || routes) pushLog(s, 'success', 'effect-reveal', `${control.name}: ${target.name} shows up on the map${routes ? ', with a secret way in' : ''}.`, { nodeId: target.id });
      logDiscovered(s, rs, discoverFromAllOpen(enc, s));
      return;
    }
    case 'lock':
      if (!ts.unlocked || target.type === 'entry') return;
      relock(s, target);
      pushLog(s, 'warning', 'effect-lock', `${control.name}: ${target.name} locks again.`, { nodeId: target.id });
      return;
  }
}

/** Locks an open node again. Nodes behind it stay as they are but can't be reached through it. */
function relock(s: Session, node: NetNode) {
  const ns = st(s, node);
  ns.discovered = true;
  ns.unlocked = false;
  delete ns.decoy;
  delete ns.checkPassed;
  if (node.type === 'root') s.root = false;
  s.openOrder = (s.openOrder ?? []).filter((id) => id !== node.id);
}

/** True if the hacker has an open Search node to use. */
export function canSearch(enc: Encounter, session: Session): boolean {
  return enc.nodes.some((n) => n.type === 'search' && isOpen(session, n.id));
}

export function search(enc: Encounter, session: Session, rs: Ruleset, term: string): { session: Session; found: NetNode[] } {
  if (!canSearch(enc, session)) throw new Error('No open Search node');
  const q = term.trim().toLowerCase();
  const s = clone(session);
  const found =
    q.length < 2
      ? []
      : enc.nodes.filter(
          (n) =>
            !nodeState(s, n.id).discovered &&
            canBeFound(n, s) &&
            !(n.type === 'alarm' && (n.variant ?? 'silent') === 'silent') &&
            (n.name.toLowerCase().includes(q) || n.content.toLowerCase().includes(q)),
        );
  for (const n of found) st(s, n).discovered = true;
  // Secret routes into a node whose name matches, once that node is known.
  let routes = 0;
  if (q.length >= 2) for (const n of enc.nodes) if (n.name.toLowerCase().includes(q) && nodeState(s, n.id).discovered) routes += findRoutes(s, n);
  if (routes) found.push(...discoverFromAllOpen(enc, s));
  if (found.length) say(s, rs, 'success', 'searchFound', { term, names: found.map((n) => n.name).join(', ') });
  else if (!routes) say(s, rs, 'info', 'searchNothing', { term });
  if (routes) pushLog(s, 'success', 'routes-found', `Search maps ${routes} secret route${routes === 1 ? '' : 's'} in.`);
  return { session: s, found };
}

// ---------------------------------------------------------------- wards (arcana.ts)

export const ordinal = (n: number) => (n === 1 ? '1st' : n === 2 ? '2nd' : n === 3 ? '3rd' : `${n}th`);

function wardOf(s: Session, node: NetNode): WardState {
  return (st(s, node).ward ??= {});
}

/** What players call the ward: its name once identified, otherwise its kind. */
function wardName(node: NetNode, ws: WardState): string {
  if (!node.ward) return 'ward';
  if (ws.identified) return node.ward.name;
  return node.ward.kind === 'glyph' ? 'trigger' : node.ward.kind === 'veil' ? 'illusion' : 'esper seal';
}

/** Ends a ward for good. A veil ending shows the part it hid. */
function endWard(enc: Encounter, s: Session, rs: Ruleset, node: NetNode, text: string) {
  const ws = wardOf(s, node);
  ws.ended = true;
  ws.found = true;
  delete ws.suppressedUntil;
  pushLog(s, 'success', 'ward-ended', text, { nodeId: node.id });
  if (node.ward?.kind === 'veil') revealVeiled(enc, s, rs, node);
}

function revealVeiled(enc: Encounter, s: Session, rs: Ruleset, node: NetNode) {
  wardOf(s, node).found = true;
  const ns = st(s, node);
  if (!ns.discovered && canBeFound(node, s)) {
    ns.discovered = true;
    logDiscovered(s, rs, [node]);
    if (isOpen(s, node.id)) logDiscovered(s, rs, cascadeDiscover(enc, s, node.id));
  }
}

/** A glyph goes off: damage, or every alarm rings. Mutates the cloned session. */
function fireGlyph(enc: Encounter, s: Session, rs: Ruleset, node: NetNode, actor: string | undefined, opts: Opts) {
  const w = node.ward!;
  const ws = wardOf(s, node);
  ws.fired = true;
  ws.ended = true;
  ws.found = true;
  delete ws.suppressedUntil;
  const effect = w.effect ?? 'damage';
  if (effect === 'alarm') {
    pushLog(s, 'warning', 'glyph-alarm', `TRIGGER: a ${w.name} on ${node.name} flares. Every alarm and trace fires.`, { nodeId: node.id });
    for (const t of enc.nodes) {
      if ((t.type === 'alarm' || t.type === 'trace') && isLive(s, t) && !nodeState(s, t.id).fired) fireTrap(enc, s, rs, t, actor, opts);
    }
    return;
  }
  const dice = parseDice(w.damage);
  if (effect === 'none' || !dice) {
    pushLog(s, 'warning', 'glyph', `TRIGGER: a ${w.name} on ${node.name} goes off.${w.note ? ` ${w.note}` : ''}`, { nodeId: node.id });
    return;
  }
  const rolls = rollDice(dice.count, dice.die, opts.rng);
  const dmg = Math.max(0, rolls.reduce((a, b) => a + b, 0) + dice.plus);
  const save = w.save ? `, DC ${w.dc} ${w.save} save for half` : '';
  pushLog(s, 'failure', 'glyph', `TRIGGER: a ${w.name} on ${node.name} erupts: ${dmg} ${w.damageType ?? ''} damage (${w.damage})${save}.`.replace('  ', ' '), { nodeId: node.id });
}

/**
 * A check against a ward.
 * find: Investigation against the caster's DC locates a glyph or seal on the part, and sees through any veil on the parts just past it.
 * identify: Arcana against identifyBase + level names the ward.
 * unravel: Arcana against the caster's DC ends a glyph or veil, or quiets a seal for a while. A glyph botched by 5 or more goes off.
 */
export function wardCheck(
  enc: Encounter,
  session: Session,
  rs: Ruleset,
  nodeId: string,
  purpose: WardPurpose,
  check: CheckInput,
  opts: Opts = {},
): { session: Session; result: CheckResult | null } {
  const node = getNode(enc, nodeId);
  if (!node) throw new Error(`No node ${nodeId}`);
  if (!nodeState(session, nodeId).discovered) throw new Error('Players have not found that part');
  const s = clone(session);
  const A = arcanaOf(rs);
  const w = node.ward && !wardState(s, nodeId).ended ? node.ward : undefined;
  if (purpose === 'find') {
    // Roll against the ward if there is one, else against nothing: players can't tell the difference.
    const targets: NetNode[] = [];
    if (w && w.kind !== 'veil') targets.push(node);
    targets.push(...childrenOf(enc, nodeId).filter((c) => veiled(c, s) && canBeFound(c, s)));
    let found = 0;
    let result: CheckResult | null = null;
    for (const t of targets) {
      const r = rs.resolveCheck(check, t.ward!.dc);
      result ??= r;
      if (!r.success) continue;
      found++;
      if (t.ward!.kind === 'veil') {
        pushLog(s, 'success', 'veil-seen', `${t.name} was hidden behind an illusion. You see through it.`, { nodeId: t.id });
        revealVeiled(enc, s, rs, t);
      } else {
        const ws = wardOf(s, t);
        ws.found = true;
        pushLog(s, 'warning', 'ward-found', t.ward!.kind === 'glyph' ? `You find a hidden trigger worked into ${t.name}.` : `You find the traces of an esper seal on ${t.name}.`, { nodeId: t.id });
      }
    }
    if (!found) pushLog(s, 'info', 'ward-none', `You scan ${node.name} closely and find nothing unusual.`, { nodeId });
    return { session: s, result };
  }
  if (!w || !wardKnown(s, nodeId)) throw new Error(`Nothing known on ${node.name} to ${purpose === 'identify' ? 'study' : 'unravel'}. Find it first (Investigation or ${A.detect}).`);
  const ws = wardOf(s, node);
  if (purpose === 'identify') {
    const result = rs.resolveCheck(check, identifyDc(rs, w));
    if (result.success) {
      ws.identified = true;
      const word = w.password ? ' It answers to a command word.' : '';
      pushLog(s, 'success', 'ward-identified', `You recognise the ${w.kind === 'glyph' ? 'trigger' : w.kind} on ${node.name}: ${w.name}, ${ordinal(w.level)} ${A.level}${w.school ? ` (${w.school})` : ''}.${word}${w.note ? ` ${w.note}` : ''}`, { nodeId });
      s.log.at(-1)!.publicText = s.log.at(-1)!.text;
    } else {
      pushLog(s, 'info', 'ward-unknown', `The pattern on ${node.name} eludes you. ${result.total} vs DC ${result.dc}.`, { nodeId });
      s.log.at(-1)!.publicText = `The pattern on ${node.name} eludes you.`;
    }
    return { session: s, result };
  }
  // unravel
  if (!wardActive(node, s)) throw new Error(`The ${wardName(node, ws)} on ${node.name} is already quiet.`);
  const result = rs.resolveCheck(check, w.dc);
  const name = wardName(node, ws);
  if (result.success) {
    if (w.kind === 'seal') {
      ws.suppressedUntil = s.round + A.suppress.unravel;
      pushLog(s, 'success', 'ward-suppressed', `You hack the ${name} on ${node.name}. It falls quiet for ${A.suppress.unravel} rounds.`, { nodeId });
    } else {
      endWard(enc, s, rs, node, `You wipe the ${name} on ${node.name}. It fades harmlessly.`);
    }
    s.log.at(-1)!.publicText = s.log.at(-1)!.text;
  } else {
    recordFailure(s, check.actor);
    pushLog(s, 'failure', 'ward-unravel-failed', `The ${name} on ${node.name} resists you. ${result.total} vs DC ${result.dc}.`, { nodeId });
    s.log.at(-1)!.publicText = `The ${name} on ${node.name} resists you.`;
    // A failed hack on a ward is noisy like any failed hack: heat +1, or +2 when missed by 5.
    addHeat(enc, s, rs, result.margin <= -5 ? 2 : 1, opts);
    if (w.kind === 'glyph' && result.margin <= -5) fireGlyph(enc, s, rs, node, check.actor, opts);
  }
  return { session: s, result };
}

/**
 * Speak a command word at a part. The ward's word quiets it for a minute (a glyph lets you pass);
 * otherwise it is tried as the part's own password, as the 'password' action does.
 */
export function speakWard(enc: Encounter, session: Session, rs: Ruleset, nodeId: string, text: string): Session {
  const node = getNode(enc, nodeId);
  if (!node) throw new Error(`No node ${nodeId}`);
  if (!nodeState(session, nodeId).discovered) throw new Error('Players have not found that part');
  const s = clone(session);
  const said = text.trim().slice(0, 100);
  if (node.ward && wardActive(node, s) && wordMatches(node.ward, said)) {
    const rounds = arcanaOf(rs).suppress.word;
    const ws = wardOf(s, node);
    ws.suppressedUntil = s.round + rounds;
    ws.sensed = true;
    pushLog(s, 'success', 'ward-word', `The ${wardName(node, ws)} on ${node.name} accepts the password and lets you through for ${rounds} rounds.`, { nodeId });
  } else if (node.password && !attemptBlock(enc, s, nodeId)) {
    // Not the ward's word: try it as the part's own key or password.
    return enterPassword(enc, session, rs, nodeId, said);
  } else {
    pushLog(s, 'info', 'ward-word-wrong', `You try a word at ${node.name}. Nothing happens.`, { nodeId });
  }
  return s;
}

/** GM: set a ward's state by hand (found, identified, ended, or suppressed for some rounds). */
export function gmSetWard(enc: Encounter, session: Session, nodeId: string, patch: Partial<Pick<WardState, 'sensed' | 'found' | 'identified' | 'ended'>> & { suppressRounds?: number }): Session {
  const node = getNode(enc, nodeId);
  if (!node?.ward) throw new Error('No ward there');
  const s = clone(session);
  const ws = wardOf(s, node);
  for (const k of ['sensed', 'found', 'identified', 'ended'] as const) if (typeof patch[k] === 'boolean') ws[k] = patch[k];
  if (typeof patch.suppressRounds === 'number') {
    if (patch.suppressRounds > 0) ws.suppressedUntil = s.round + Math.min(1000, Math.trunc(patch.suppressRounds));
    else delete ws.suppressedUntil;
  }
  if (node.ward.kind === 'veil' && (ws.found || ws.ended)) {
    const ns = st(s, node);
    if (!ns.discovered && canBeFound(node, s) && pathOpen(enc, s, node.id)) ns.discovered = true;
  }
  pushLog(s, 'gm', 'gm-ward', `GM: ward on ${node.name} updated.`, { nodeId, gmOnly: true });
  return s;
}


/**
 * Esper Sense (or Detect Magic): every ward on a found node shows its aura and
 * domain, triggers are located and veiled nodes appear.
 */
export function senseWards(enc: Encounter, session: Session, rs: Ruleset): Session {
  const s = clone(session);
  const A = arcanaOf(rs);
  const found = enc.nodes.filter((n) => n.ward && !wardState(s, n.id).ended && veiled(n, s) && canBeFound(n, s) && pathOpen(enc, s, n.id));
  for (const n of found) {
    st(s, n).discovered = true;
    wardOf(s, n).found = true;
  }
  const seen: NetNode[] = [];
  for (const n of enc.nodes) {
    if (!n.ward || wardState(s, n.id).ended || !nodeState(s, n.id).discovered) continue;
    const ws = wardOf(s, n);
    ws.sensed = true;
    if (n.ward.kind !== 'seal') ws.found = true;
    seen.push(n);
  }
  if (seen.length) pushLog(s, 'success', 'searchFound', `${A.detect}: you sense ${seen.map((n) => (n.ward!.school ? `${n.name} (${n.ward!.school})` : n.name)).join(', ')}.`);
  else pushLog(s, 'info', 'searchNothing', `${A.detect}: nothing.`);
  return s;
}

/** Lock Breaker or Black Hat (Knock in fantasy games): suppresses a seal on the node for 10 minutes. */
export function castOpen(enc: Encounter, session: Session, rs: Ruleset, nodeId: string): Session {
  const node = getNode(enc, nodeId);
  if (!node) throw new Error(`No node ${nodeId}`);
  if (!nodeState(session, nodeId).discovered) throw new Error('Players have not found that node');
  const s = clone(session);
  const A = arcanaOf(rs);
  if (node.ward?.kind === 'seal' && wardActive(node, s)) {
    const ws = wardOf(s, node);
    ws.suppressedUntil = s.round + A.suppress.open;
    ws.sensed = true;
    pushLog(s, 'success', 'ward-suppressed', `${A.open}: the ${wardName(node, ws)} on ${node.name} is suppressed for ${A.suppress.open} rounds.`, { nodeId });
  } else {
    pushLog(s, 'info', 'ward-open-nothing', `${A.open}: no seal on ${node.name} to suppress.`, { nodeId });
  }
  return s;
}

/**
 * Unravel Effect (or Dispel Magic) on a node: ends its ward. A ward of a higher
 * rank than the power needs a check against 10 + its rank.
 */
export function castDispel(enc: Encounter, session: Session, rs: Ruleset, nodeId: string, slot = 3, check?: CheckInput): Session {
  const node = getNode(enc, nodeId);
  if (!node) throw new Error(`No node ${nodeId}`);
  if (!nodeState(session, nodeId).discovered) throw new Error('Players have not found that node');
  const s = clone(session);
  const A = arcanaOf(rs);
  const level = Math.max(1, Math.min(9, Math.trunc(Number(slot) || 3)));
  if (!node.ward || wardState(s, nodeId).ended) {
    pushLog(s, 'info', 'dispel-nothing', `${A.dispel}: nothing on ${node.name} to end.`, { nodeId });
    return s;
  }
  const ws = wardOf(s, node);
  const name = wardName(node, ws);
  if (node.ward.level > level) {
    if (!check) throw new Error(`${name} is stronger than ${A.dispel} at ${A.level} ${level}. Roll a ${A.dispelAbility} check (DC ${dispelDc(node.ward)}).`);
    const result = rs.resolveCheck(check, dispelDc(node.ward));
    if (!result.success) {
      pushLog(s, 'failure', 'dispel-failed', `${A.dispel}: the ${name} on ${node.name} holds. ${result.total} vs DC ${result.dc}.`, { nodeId });
      s.log.at(-1)!.publicText = `${A.dispel}: the ${name} on ${node.name} holds.`;
      ws.sensed = true;
      return s;
    }
  }
  endWard(enc, s, rs, node, `${A.dispel}: the ${name} on ${node.name} unravels.`);
  return s;
}

// ---------------------------------------------------------------- GM controls

/** GM: open or close a node without a check. */
export function gmSetUnlocked(enc: Encounter, session: Session, ruleset: Ruleset, nodeId: string, unlocked: boolean): Session {
  const node = getNode(enc, nodeId);
  if (!node) throw new Error(`No node ${nodeId}`);
  if (node.type === 'entry' && !unlocked) throw new Error('Entry cannot be locked');
  const s = clone(session);
  if (unlocked) {
    pushLog(s, 'gm', 'gm-unlock', ruleset.messages.gmUnlock(node), { nodeId });
    logDiscovered(s, ruleset, onUnlock(enc, s, ruleset, node));
  } else {
    const ns = st(s, node);
    ns.discovered = true;
    ns.unlocked = false;
    delete ns.decoy;
    pushLog(s, 'gm', 'gm-lock', ruleset.messages.gmLock(node), { nodeId });
  }
  return s;
}

/** GM: show or hide a node from players. */
export function gmSetDiscovered(enc: Encounter, session: Session, ruleset: Ruleset, nodeId: string, discovered: boolean): Session {
  const node = getNode(enc, nodeId);
  if (!node) throw new Error(`No node ${nodeId}`);
  if (node.type === 'entry' && !discovered) throw new Error('Entry is always visible');
  const s = clone(session);
  const ns = st(s, node);
  ns.discovered = discovered;
  pushLog(s, 'gm', discovered ? 'gm-reveal' : 'gm-hide', discovered ? ruleset.messages.gmReveal(node) : ruleset.messages.gmHide(node), {
    nodeId,
    gmOnly: !discovered,
  });
  if (discovered && ns.unlocked && !ns.decoy) logDiscovered(s, ruleset, cascadeDiscover(enc, s, nodeId));
  return s;
}

/** GM: add a free-text line to the log. */
export function gmNote(session: Session, text: string, gmOnly = false): Session {
  const s = clone(session);
  pushLog(s, 'gm', 'gm-note', text, { gmOnly });
  return s;
}

export function gmSetConnection(session: Session, connection: ConnectionType): Session {
  const s = clone(session);
  s.connection = connection;
  return s;
}

export function gmSetRoot(session: Session, rs: Ruleset, root: boolean): Session {
  const s = clone(session);
  s.root = root;
  if (root) say(s, rs, 'gm', 'rootAccess', { name: 'GM' });
  return s;
}

export function gmAddHacker(session: Session, rs: Ruleset, name: string, intMod = 3, proficiency = 2): Session {
  const s = clone(session);
  let i = Object.keys(s.hackers).length + 1;
  while (s.hackers[`h${i}`]) i++;
  s.hackers[`h${i}`] = makeHacker(rs, `h${i}`, name, intMod, proficiency);
  return s;
}

export function gmUpdateHacker(
  session: Session,
  rs: Ruleset,
  id: string,
  patch: Partial<Pick<HackerState, 'name' | 'intMod' | 'proficiency' | 'cp' | 'feedback' | 'role' | 'cls'>>,
): Session {
  const s = clone(session);
  const h = s.hackers[id];
  if (!h) throw new Error(`No hacker ${id}`);
  const fullBefore = h.cp === h.maxCp;
  const { role, cls, ...rest } = patch;
  Object.assign(h, rest);
  if (role === 'lead') for (const o of Object.values(s.hackers)) o.role = o.id === id ? 'lead' : 'support';
  else if (role === 'support') h.role = 'support';
  if (cls !== undefined) h.cls = cls === 'cybermancer' || cls === 'engineer' ? cls : null;
  h.maxCp = rs.maxCp(h.intMod, h.proficiency);
  if (patch.cp === undefined && (fullBefore || h.cp > h.maxCp)) h.cp = h.maxCp;
  h.cp = Math.max(0, Math.min(h.maxCp, h.cp));
  return s;
}

export function gmRemoveHacker(session: Session, id: string): Session {
  if (Object.keys(session.hackers).length <= 1) throw new Error('Keep at least one hacker');
  const s = clone(session);
  delete s.hackers[id];
  return s;
}

/** GM: let a crashed or locked-out hacker back in, with CP restored if it ran out. */
export function gmReconnect(session: Session, rs: Ruleset, id: string): Session {
  const s = clone(session);
  const h = s.hackers[id];
  if (!h) throw new Error(`No hacker ${id}`);
  h.status = 'connected';
  if (h.cp === 0) h.cp = h.maxCp;
  say(s, rs, 'info', 'reconnect', { hacker: h.name });
  return s;
}

/**
 * Brings a session in line with an encounter that was edited after the session started:
 * new nodes get their start state, deleted nodes are dropped.
 */
export function reconcileSession(enc: Encounter, session: Session, rs?: Ruleset): Session {
  const s = clone(session);
  // Sessions saved by stage 1 lack the newer fields.
  s.hackers ??= {};
  for (const [id, h] of Object.entries(s.hackers)) {
    if (!h.id && rs) s.hackers[id] = { ...makeHacker(rs, id, 'Hacker'), failures: h.failures ?? 0 };
  }
  if (rs && Object.keys(s.hackers).length === 0) s.hackers.h1 = makeHacker(rs, 'h1', 'Hacker');
  s.root ??= false;
  s.rank ??= 'visitor';
  s.showAllDcs ??= false;
  s.lockout ??= null;
  s.threats ??= {};
  s.trace ??= null;
  s.purge ??= null;
  s.copied ??= [];
  s.round ??= 1;
  s.connection ??= 'basic';
  if (s.objectivesDone) s.objectivesDone = s.objectivesDone.filter((id) => (enc.objectives ?? []).some((o) => o.id === id));
  s.formatVersion = SESSION_FORMAT_VERSION;

  const ids = new Set(enc.nodes.map((n) => n.id));
  for (const id of Object.keys(s.nodes)) if (!ids.has(id)) delete s.nodes[id];
  for (const id of Object.keys(s.threats)) if (!ids.has(id)) delete s.threats[id];
  if (s.trace && !ids.has(s.trace.nodeId)) s.trace = null;
  if (s.purge && !ids.has(s.purge.nodeId)) s.purge = null;
  if (s.lockout && !ids.has(s.lockout.nodeId)) s.lockout = null;
  s.copied = s.copied.filter((id) => ids.has(id));
  for (const n of enc.nodes) {
    if (!s.nodes[n.id]) {
      const parentOpen = n.parentId ? liveParents(n, s).some((p) => isOpen(s, p) && nodeState(s, p).discovered) : true;
      s.nodes[n.id] = {
        discovered: n.type === 'entry' || (!concealed(n) && canBeFound(n, s) && (n.visibleAtStart || parentOpen)),
        unlocked: n.type === 'entry' || !n.locked,
      };
    }
    if (n.type === 'threat' && rs && !s.threats[n.id]) s.threats[n.id] = threatState(rs, n);
  }
  const e = entryNode(enc);
  s.nodes[e.id] = { discovered: true, unlocked: true };
  return s;
}

// ---------------------------------------------------------------- heat, the sysadmin sweep and alerts

function sweepText(w: SweepState, now: number): string {
  const n = w.unit === 'seconds' && w.endsAt !== null ? Math.max(0, Math.ceil((w.endsAt - now) / 1000)) : w.remaining;
  return w.unit === 'rounds' ? `${n} round${n === 1 ? '' : 's'}` : `${n} seconds`;
}

export function heatLimit(enc: Encounter): number {
  return Math.max(0, Math.floor(enc.heatLimit ?? 0));
}

/** Failed checks build heat. At the limit the network goes on alert, once. */
function addHeat(enc: Encounter, s: Session, rs: Ruleset, amount: number, opts: Opts) {
  const limit = heatLimit(enc);
  if (!limit || amount <= 0 || s.alert) return;
  s.heat = (s.heat ?? 0) + amount;
  if (s.heat >= limit) raiseAlert(enc, s, rs, 'heat', opts);
  else if (s.heat * 4 >= limit * 3 && s.heat - amount < Math.ceil((limit * 3) / 4))
    pushLog(s, 'warning', 'heat-high', 'HEAT RISING: the logs are filling with errors. Someone will notice soon.');
}

const ALERT_TEXT: Record<'heat' | 'sweep' | 'gm', string> = {
  heat: 'NETWORK ALERT: too many errors in the logs. Security wakes up: alarms and traces are live.',
  sweep: 'NETWORK ALERT: the sysadmin\'s sweep finds the intrusion. Alarms and traces are live.',
  gm: 'NETWORK ALERT: the intrusion has been noticed. Alarms and traces are live.',
};

/**
 * The network notices the intrusion: every armed alarm and trace that has not
 * gone off yet fires. With root access the hackers are the admin, so nothing fires.
 */
function raiseAlert(enc: Encounter, s: Session, rs: Ruleset, cause: 'heat' | 'sweep' | 'gm', opts: Opts) {
  if (s.alert) return;
  s.alert = { at: new Date(opts.now ?? Date.now()).toISOString(), cause };
  s.sweep = null;
  if (s.root) {
    pushLog(s, 'info', 'network-alert-root', 'The network goes on alert, but with root access the hackers are the admin. Nothing fires.');
    return;
  }
  pushLog(s, 'warning', 'network-alert', ALERT_TEXT[cause]);
  for (const trap of enc.nodes.filter((t) => (t.type === 'alarm' || t.type === 'trace') && isLive(s, t) && !nodeState(s, t.id).fired)) {
    fireTrap(enc, s, rs, trap, undefined, opts);
  }
  if (enc.resecure) resecure(enc, s);
}

/** Node types the sysadmin can lock again: routes and files, not Entry, root, daemons, specials or countermeasures. */
const RESECURABLE = new Set<NodeType>(['directory', 'firewall', 'data', 'control', 'skill']);

/**
 * Re-securing: the sysadmin locks the last node the hackers opened, preferring
 * one with nodes behind it (so a route closes). Another open route still works.
 */
function resecure(enc: Encounter, s: Session) {
  const order = [...(s.openOrder ?? [])].reverse();
  const ok = (id: string) => {
    const n = getNode(enc, id);
    return !!n && RESECURABLE.has(n.type) && isOpen(s, id);
  };
  const id = order.find((x) => ok(x) && childrenOf(enc, x).length > 0) ?? order.find(ok);
  const node = id ? getNode(enc, id) : undefined;
  if (!node) return;
  relock(s, node);
  pushLog(s, 'warning', 'resecure', `The sysadmin re-secures ${node.name}. It is locked again${childrenOf(enc, node.id).length ? '; routes through it are closed' : ''}.`, { nodeId: node.id });
}

/** GM: mark a secret route found (or hidden again). */
export function gmSetRouteFound(enc: Encounter, session: Session, rs: Ruleset, nodeId: string, parentId: string, found: boolean): Session {
  const node = getNode(enc, nodeId);
  if (!node || !isSecretRoute(node, parentId)) throw new Error('No such secret route');
  const s = clone(session);
  const key = routeKey(parentId, nodeId);
  if (found) {
    findRoutes(s, node, parentId);
    pushLog(s, 'gm', 'gm-route', `GM: a secret route into ${node.name} is found.`, { nodeId });
    logDiscovered(s, rs, discoverFromAllOpen(enc, s));
  } else {
    s.routesFound = (s.routesFound ?? []).filter((k) => k !== key);
    pushLog(s, 'gm', 'gm-route', `GM: the secret route into ${node.name} is hidden again.`, { nodeId, gmOnly: true });
  }
  return s;
}

export function sweepDc(enc: Encounter, session: Session): number {
  return Math.max(1, Math.floor(enc.sweepDc ?? 12)) + (session.sweep?.distractions ?? 0);
}

/**
 * Distract the sysadmin (Deception or Persuasion, made by anyone at the table).
 * Success: +2 rounds and the next try is 1 harder. Failing by 5 or more: the admin hurries, -1 round.
 */
export function distractAdmin(enc: Encounter, session: Session, rs: Ruleset, check: CheckInput, who: string, opts: Opts = {}): { session: Session; result: CheckResult } {
  if (!session.sweep) throw new Error('No sysadmin sweep is coming');
  if (session.alert) throw new Error('The network is already on alert');
  const s = clone(session);
  const now = opts.now ?? Date.now();
  const w = s.sweep!;
  const result = rs.resolveCheck(check, sweepDc(enc, session));
  const delta = result.success ? 2 : result.margin <= -5 ? -1 : 0;
  const amount = w.unit === 'rounds' ? delta : delta * roundSeconds(rs, enc);
  if (w.unit === 'seconds' && w.endsAt !== null) w.endsAt += amount * 1000;
  else w.remaining += amount;
  if (result.success) w.distractions += 1;
  const name = who.trim().slice(0, 40) || 'Someone';
  const time = sweepText(w, now);
  if (delta > 0) pushLog(s, 'success', 'distract-success', `${name} keeps the sysadmin busy. Sweep in ${time}. ${result.total} vs DC ${result.dc}.`);
  else if (delta < 0) pushLog(s, 'failure', 'distract-slip', `${name}'s distraction makes the sysadmin suspicious. Sweep in ${time}. ${result.total} vs DC ${result.dc}.`);
  else pushLog(s, 'info', 'distract-hold', `${name} can't hold the sysadmin's attention. Sweep in ${time}. ${result.total} vs DC ${result.dc}.`);
  s.log.at(-1)!.publicText = s.log.at(-1)!.text.replace(/ \d+ vs DC \d+\.$/, '');
  const left = w.unit === 'seconds' && w.endsAt !== null ? w.endsAt - now : w.remaining;
  if (left <= 0) raiseAlert(enc, s, rs, 'sweep', opts);
  return { session: s, result };
}

/** GM: set the heat, raise the alert by hand, or stand the network down. */
export function gmSetHeat(enc: Encounter, session: Session, rs: Ruleset, heat: number, opts: Opts = {}): Session {
  const s = clone(session);
  s.heat = Math.max(0, Math.floor(Number.isFinite(heat) ? heat : 0));
  const limit = heatLimit(enc);
  if (limit && s.heat >= limit) raiseAlert(enc, s, rs, 'heat', opts);
  return s;
}

export function gmAlert(enc: Encounter, session: Session, rs: Ruleset, on: boolean, opts: Opts = {}): Session {
  const s = clone(session);
  if (on) raiseAlert(enc, s, rs, 'gm', opts);
  else if (s.alert) {
    s.alert = null;
    s.heat = 0;
    pushLog(s, 'gm', 'alert-cleared', 'The network stands down. Heat is back to zero.');
  }
  return s;
}

// ---------------------------------------------------------------- objectives

/** The run's objectives. With none set, gaining root access is the goal. */
export function objectivesOf(enc: Encounter): Objective[] {
  return enc.objectives?.length ? enc.objectives : [{ id: 'root', kind: 'root' }];
}

export function objectiveLabel(enc: Encounter, o: Objective): string {
  if (o.label?.trim()) return o.label.trim();
  const name = o.nodeId ? (getNode(enc, o.nodeId)?.name ?? 'a node') : 'a node';
  switch (o.kind) {
    case 'root':
      return 'Gain root access';
    case 'open':
      return `Break into ${name}`;
    case 'control':
      return `Operate ${name}`;
    default:
      return 'Objective';
  }
}

function objectiveMet(s: Session, o: Objective): boolean {
  switch (o.kind) {
    case 'root':
      return s.root;
    case 'open':
      return !!o.nodeId && (isOpen(s, o.nodeId) || !!nodeState(s, o.nodeId).destroyed);
    case 'control':
      return !!o.nodeId && !!nodeState(s, o.nodeId).used;
    default:
      return false;
  }
}

/** Every hacker has left the network (or was thrown out of it). */
function allJackedOut(s: Session): boolean {
  return Object.values(s.hackers).every((h) => h.status !== 'connected');
}

/** The goal is met: enough objectives done. Jacking out may still be needed. */
export function goalMet(enc: Encounter, s: Session): boolean {
  const all = objectivesOf(enc);
  const done = new Set(s.objectivesDone ?? []);
  return enc.objectiveMode === 'any' ? all.some((o) => done.has(o.id)) : all.every((o) => done.has(o.id));
}

/**
 * Ticks off objectives that are now met and marks the run complete when the goal is reached.
 * Called after every action. Returns the same object when nothing changed.
 */
export function updateObjectives(enc: Encounter, session: Session, rs: Ruleset, opts: Opts = {}): Session {
  if (session.complete) return session;
  const done = new Set(session.objectivesDone ?? []);
  const newly = objectivesOf(enc).filter((o) => !done.has(o.id) && objectiveMet(session, o));
  const already = goalMet(enc, session);
  if (!newly.length && (!!session.reopened || !(already && (!enc.requireJackOut || allJackedOut(session))))) return session;
  const s = clone(session);
  s.objectivesDone = [...done, ...newly.map((o) => o.id)];
  const many = objectivesOf(enc).length > 1;
  if (many) for (const o of newly) pushLog(s, 'success', 'objective-done', `OBJECTIVE: ${objectiveLabel(enc, o)}. Done.`);
  if (!goalMet(enc, s) || s.reopened) return s;
  if (enc.requireJackOut && !allJackedOut(s)) {
    if (!already) pushLog(s, 'success', 'objective-exfil', 'GOAL REACHED. Now jack out before anyone notices.');
    return s;
  }
  completeRun(s, rs, opts);
  return s;
}

function completeRun(s: Session, _rs: Ruleset, opts: Opts) {
  s.complete = { at: new Date(opts.now ?? Date.now()).toISOString(), round: s.round };
  s.trace = null;
  s.sweep = null;
  pushLog(s, 'success', 'objective-complete', 'OBJECTIVE COMPLETE. The run is a success.');
}

/** GM: tick or untick one objective. */
export function gmSetObjective(enc: Encounter, session: Session, rs: Ruleset, id: string, done: boolean, opts: Opts = {}): Session {
  const o = objectivesOf(enc).find((x) => x.id === id);
  if (!o) throw new Error('No such objective');
  const s = clone(session);
  const set = new Set(s.objectivesDone ?? []);
  if (done) set.add(id);
  else set.delete(id);
  s.objectivesDone = [...set];
  pushLog(s, 'gm', 'gm-objective', `GM: "${objectiveLabel(enc, o)}" ${done ? 'done' : 'not done yet'}.`, { gmOnly: true });
  if (!done && s.complete && !goalMet(enc, s)) s.complete = null;
  return updateObjectives(enc, s, rs, opts);
}

/** GM: declare the run complete, or take it back. */
export function gmSetComplete(_enc: Encounter, session: Session, rs: Ruleset, complete: boolean, opts: Opts = {}): Session {
  const s = clone(session);
  if (complete && !s.complete) {
    s.reopened = false;
    completeRun(s, rs, opts);
  } else if (!complete && s.complete) {
    s.complete = null;
    s.reopened = true;
    pushLog(s, 'gm', 'gm-reopen', 'GM: the run is back on.');
  }
  return s;
}

// ---------------------------------------------------------------- edges (minigames, planning, complications)

function mergeBoost(a: Boost | null | undefined, b: Boost): Boost {
  if (!a) return { ...b };
  const out: Boost = { from: `${a.from}, ${b.from}`, bonus: (a.bonus ?? 0) + (b.bonus ?? 0) };
  if (a.advantage || b.advantage) out.advantage = true;
  if (a.disadvantage || b.disadvantage) out.disadvantage = true;
  if (!out.bonus) delete out.bonus;
  return out;
}

/** Everything waiting for the next hack check on a node: the node's own edge and any complication. */
export function pendingBoost(session: Session, nodeId: string): Boost | null {
  const edge = nodeState(session, nodeId).edge;
  const next = session.nextCheck ?? null;
  if (!edge && !next) return null;
  return next ? mergeBoost(edge, next) : { ...edge! };
}

export function boostText(b: Boost): string {
  const parts: string[] = [];
  if (b.advantage && !b.disadvantage) parts.push('advantage');
  if (b.disadvantage && !b.advantage) parts.push('disadvantage');
  if (b.bonus) parts.push(b.bonus > 0 ? `+${b.bonus}` : String(b.bonus));
  return `${parts.join(' and ') || 'no change'} (${b.from})`;
}

/** Uses up the edges on a node and the next-check complication. Returns their text for the log. */
function consumeBoosts(s: Session, node: NetNode): string | null {
  const b = pendingBoost(s, node.id);
  if (!b) return null;
  delete st(s, node).edge;
  s.nextCheck = null;
  return boostText(b);
}

/** An edge-mode puzzle: right gives advantage (and +1 per extra matrix target); wrong costs nothing but a try. */
function solveForEdge(s: Session, node: NetNode, answer: unknown, epoch: number, who?: string): Session {
  const p = node.puzzle!;
  const ns = st(s, node);
  const what = PUZZLE_NAMES[p.kind] ?? 'puzzle';
  if ((ns.puzzleTries ?? 0) >= EDGE_TRIES) throw new Error('The edge on this node is burned');
  if (checkAnswer(p, answer, { epoch })) {
    ns.puzzleSolved = true;
    const extra = p.kind === 'matrix' && Array.isArray(answer) ? matrixUploads(p, answer as number[]).length - 1 : 0;
    ns.edge = mergeBoost(ns.edge, { advantage: true, ...(extra > 0 ? { bonus: extra } : {}), from: what });
    pushLog(s, 'success', 'puzzle-edge', `EDGE: ${who ? `${who} cracks` : 'the'} ${what} on ${node.name}. The next check on it has ${boostText(ns.edge)}.`, { nodeId: node.id });
    return s;
  }
  ns.puzzleTries = (ns.puzzleTries ?? 0) + 1;
  const left = EDGE_TRIES - ns.puzzleTries;
  pushLog(s, 'info', 'puzzle-edge-miss', `NO EDGE: wrong ${what} on ${node.name}. ${left > 0 ? `${left} tr${left === 1 ? 'y' : 'ies'} left.` : 'The edge is burned; hack it the hard way.'}`, { nodeId: node.id });
  return s;
}

// ---------------------------------------------------------------- heist planning

export function planningRules(enc: Encounter): { rolls: number; dc: number } | null {
  const p = enc.planning;
  if (!p || !(p.rolls > 0)) return null;
  return { rolls: Math.min(10, Math.floor(p.rolls)), dc: Math.max(1, Math.min(40, Math.floor(p.dc || 12))) };
}

function startSweep(enc: Encounter, s: Session, rs: Ruleset, now: number) {
  const sweep = Math.max(0, Math.floor(enc.sweepRounds ?? 0));
  if (sweep > 0) {
    const c = startCountdown(rs, enc, '', sweep, sweep * roundSeconds(rs, enc), now);
    s.sweep = { unit: c.unit, remaining: c.remaining, endsAt: c.endsAt, paused: false, distractions: 0 };
  }
}

/**
 * A scouting check before the run (any skill the GM accepts: Investigation, Computers, Stealth...).
 * Success: 1 intel, 2 if it beats the DC by 10. Failing by 5 or more: someone noticed, +1 heat.
 */
export function scout(enc: Encounter, session: Session, rs: Ruleset, check: CheckInput, who: string, opts: Opts = {}): { session: Session; result: CheckResult } {
  const rules = planningRules(enc);
  if (!rules || !session.planning?.active) throw new Error('There is no planning phase now');
  if (session.planning.rollsLeft <= 0) throw new Error('No scouting checks left');
  const s = clone(session);
  const p = s.planning!;
  p.rollsLeft -= 1;
  const result = rs.resolveCheck(check, rules.dc);
  const name = who.trim().slice(0, 40) || 'Someone';
  if (result.success) {
    const got = result.margin >= 10 ? 2 : 1;
    p.intel += got;
    pushLog(s, 'success', 'scout-success', `SCOUTING: ${name} gathers ${got} intel. ${result.total} vs DC ${result.dc}.`);
  } else if (result.margin <= -5) {
    pushLog(s, 'failure', 'scout-noticed', `SCOUTING: ${name} is noticed. ${result.total} vs DC ${result.dc}.`);
    if (heatLimit(enc)) s.heat = (s.heat ?? 0) + 1;
  } else pushLog(s, 'info', 'scout-nothing', `SCOUTING: ${name} learns nothing useful. ${result.total} vs DC ${result.dc}.`);
  s.log.at(-1)!.publicText = s.log.at(-1)!.text.replace(/ \d+ vs DC \d+\.$/, '');
  void opts;
  return { session: s, result };
}

/** Nodes "reveal" intel can find: not concealed, not members-only, with a parent already known. */
export function revealCandidates(enc: Encounter, session: Session): NetNode[] {
  return enc.nodes.filter(
    (n) => !nodeState(session, n.id).discovered && !concealed(n) && !n.membersOnly && liveParents(n, session).some((p) => nodeState(session, p).discovered),
  );
}

/**
 * Spend one intel. reveal: map the next node out from what you know. prep: DC −2 on a locked node you know
 * (at most −4). hint: one more hint on a node's puzzle. edge: advantage on the first check against a node.
 */
export function spendIntel(enc: Encounter, session: Session, rs: Ruleset, use: IntelUse, nodeId?: string): Session {
  if (!session.planning?.active) throw new Error('There is no planning phase now');
  if (session.planning.intel <= 0) throw new Error('No intel to spend');
  const s = clone(session);
  const target = nodeId ? getNode(enc, nodeId) : undefined;
  const known = target && nodeState(s, target.id).discovered;
  if (use !== 'reveal' && (!target || !known)) throw new Error('Pick a node you know about');
  switch (use) {
    case 'reveal': {
      const next = revealCandidates(enc, s)[0];
      if (!next) throw new Error('Nothing more to find from the outside');
      st(s, next).discovered = true;
      pushLog(s, 'success', 'intel-reveal', `INTEL: the crew maps ${next.name}.`, { nodeId: next.id });
      break;
    }
    case 'prep': {
      const ns = st(s, target!);
      if (ns.unlocked) throw new Error('That node is already open');
      if ((ns.dcMod ?? 0) <= -4) throw new Error('That node is as prepared as it gets (DC −4)');
      ns.dcMod = (ns.dcMod ?? 0) - 2;
      pushLog(s, 'success', 'intel-prep', `INTEL: the crew preps an exploit for ${target!.name} (DC ${ns.dcMod}).`, { nodeId: target!.id });
      break;
    }
    case 'hint': {
      const p = target!.puzzle;
      const ns = st(s, target!);
      if (!p || (ns.hints ?? 0) >= maxHints(p)) throw new Error('No hint to learn there');
      ns.hints = (ns.hints ?? 0) + 1;
      pushLog(s, 'success', 'intel-hint', `INTEL: the crew learns part of ${target!.name}'s puzzle.`, { nodeId: target!.id });
      break;
    }
    case 'edge': {
      const ns = st(s, target!);
      if (ns.unlocked) throw new Error('That node is already open');
      if (ns.edge?.advantage) throw new Error('That node already has an edge');
      ns.edge = mergeBoost(ns.edge, { advantage: true, from: 'insider intel' });
      pushLog(s, 'success', 'intel-edge', `INTEL: an insider tip on ${target!.name}: advantage on the first check.`, { nodeId: target!.id });
      break;
    }
    default:
      throw new Error('Unknown use of intel');
  }
  s.planning!.intel -= 1;
  void rs;
  return s;
}

/** GM: planning is over; the run starts (and the sweep clock with it). */
export function gmStartRun(enc: Encounter, session: Session, rs: Ruleset, opts: Opts = {}): Session {
  if (!session.planning?.active) throw new Error('The run has already started');
  const s = clone(session);
  s.planning!.active = false;
  startSweep(enc, s, rs, opts.now ?? Date.now());
  const left = s.planning!.intel;
  pushLog(s, 'info', 'run-start', `THE RUN BEGINS.${left ? ` ${left} intel went unspent.` : ''}`);
  const limit = heatLimit(enc);
  if (limit && (s.heat ?? 0) >= limit) raiseAlert(enc, s, rs, 'heat', opts);
  return s;
}

// ---------------------------------------------------------------- complications deck

export function deckCards(enc: Encounter): string[] {
  const chosen = enc.complications?.cards?.length ? new Set(enc.complications.cards) : null;
  return COMPLICATIONS.filter((c) => (!chosen || chosen.has(c.id)) && (!c.needsRival || !!enc.rival)).map((c) => c.id);
}

function pickOne<T>(list: T[], opts: Opts): T | undefined {
  if (!list.length) return undefined;
  const r = (opts.rng ?? Math.random)();
  return list[Math.min(list.length - 1, Math.floor(r * list.length))];
}

/** Draws a card and applies it. Mutates the (already cloned) session. */
function drawComplication(enc: Encounter, s: Session, rs: Ruleset, opts: Opts) {
  if (!enc.complications) return;
  s.deck ??= { pile: deckCards(enc), drawn: [] };
  if (!s.deck.pile.length) s.deck.pile = deckCards(enc);
  const id = pickOne(s.deck.pile, opts);
  if (!id) return;
  s.deck.pile = s.deck.pile.filter((c) => c !== id);
  const card = COMPLICATIONS.find((c) => c.id === id)!;
  const lockedKnown = enc.nodes.filter((n) => nodeState(s, n.id).discovered && !nodeState(s, n.id).unlocked && n.type !== 'entry' && !isCountermeasure(n.type));
  let detail = '';
  switch (id) {
    case 'shift-change':
      if (s.sweep && !s.alert) {
        if (s.sweep.unit === 'seconds' && s.sweep.endsAt !== null) s.sweep.endsAt -= roundSeconds(rs, enc) * 1000;
        else s.sweep.remaining -= 1;
        const left = s.sweep.unit === 'seconds' && s.sweep.endsAt !== null ? s.sweep.endsAt - (opts.now ?? Date.now()) : s.sweep.remaining;
        if (left <= 0) raiseAlert(enc, s, rs, 'sweep', opts);
      } else addHeat(enc, s, rs, 1, opts);
      break;
    case 'power-flicker':
      s.nextCheck = mergeBoost(s.nextCheck, { disadvantage: true, from: card.title });
      break;
    case 'backup-window':
      s.nextCheck = mergeBoost(s.nextCheck, { bonus: 2, from: card.title });
      break;
    case 'lucky-break':
      s.nextCheck = mergeBoost(s.nextCheck, { advantage: true, from: card.title });
      break;
    case 'hot-patch':
    case 'sloppy-admin': {
      const n = pickOne(lockedKnown, opts);
      if (n) {
        const ns = st(s, n);
        ns.dcMod = (ns.dcMod ?? 0) + (id === 'hot-patch' ? 2 : -2);
        detail = ` (${n.name})`;
      } else detail = ' (no locked node in sight: no effect)';
      break;
    }
    case 'log-rotation':
      if (heatLimit(enc) && !s.alert) s.heat = Math.max(0, (s.heat ?? 0) - 2);
      break;
    case 'honeypot':
      addHeat(enc, s, rs, 2, opts);
      break;
    case 'rearm': {
      const traps = enc.nodes.filter((t) => isCountermeasure(t.type) && t.type !== 'threat' && nodeState(s, t.id).disarmed && !nodeState(s, t.id).destroyed);
      const t = pickOne(traps, opts);
      if (t && !s.root) {
        const ns = st(s, t);
        ns.disarmed = false;
        ns.unlocked = false;
        ns.fired = false;
        detail = ` (${t.name})`;
      } else detail = ' (nothing to restart)';
      break;
    }
    case 'ice-shuffle':
      for (const n of enc.nodes) {
        const ns = s.nodes[n.id];
        if (n.puzzle && ns && !ns.puzzleSolved && (ns.hints ?? 0) > 0) ns.hints! -= 1;
      }
      break;
    case 'rival-surge':
      if (s.rival && !s.rival.won) rivalStep(enc, s, rs, true);
      break;
  }
  const text = `${card.title}: ${card.text}${detail}`;
  s.deck.drawn.push({ card: id, round: s.round, text });
  pushLog(s, 'warning', 'complication', `COMPLICATION. ${text}`);
}

/** GM: draw a complication now. */
export function gmDrawComplication(enc: Encounter, session: Session, rs: Ruleset, opts: Opts = {}): Session {
  if (!enc.complications) throw new Error('This network has no complications deck');
  const s = clone(session);
  drawComplication(enc, s, rs, opts);
  return s;
}

// ---------------------------------------------------------------- rival hacker

/** The rival's target node. */
export function rivalTarget(enc: Encounter): NetNode | undefined {
  if (!enc.rival) return undefined;
  const id = enc.rival.targetId ?? enc.objectives?.find((o) => o.nodeId)?.nodeId ?? enc.nodes.find((n) => n.type === 'root')?.id;
  const n = id ? getNode(enc, id) : undefined;
  return n && n.type !== 'entry' ? n : undefined;
}

/** Entry to target by the fewest nodes. Where routes converge, ties go to the main parent. */
export function rivalPath(enc: Encounter): string[] | null {
  const target = rivalTarget(enc);
  if (!target) return null;
  // Breadth-first upward from the target; the first parent-less node found is Entry.
  const next = new Map<string, string | null>([[target.id, null]]);
  const queue = [target.id];
  while (queue.length) {
    const id = queue.shift()!;
    const node = getNode(enc, id);
    const parents = node ? parentsOf(node).filter((p) => !isSecretRoute(node, p)) : [];
    if (!parents.length) {
      const path: string[] = [];
      for (let cur: string | null = id; cur; cur = next.get(cur) ?? null) path.push(cur);
      return path;
    }
    for (const p of parents) {
      if (next.has(p)) continue;
      next.set(p, id);
      queue.push(p);
    }
  }
  return null;
}

export function rivalDc(enc: Encounter, session: Session): number {
  return 10 + Math.floor(enc.rival?.bonus ?? 5) + (session.rival?.knocks ?? 0);
}

/** One step for the rival: nodes the party has opened are free; others need a check. */
function rivalStep(enc: Encounter, s: Session, rs: Ruleset, free: boolean, opts: Opts = {}) {
  const r = s.rival!;
  const path = rivalPath(enc);
  if (!path) return;
  const i = path.indexOf(r.at);
  const next = getNode(enc, path[i + 1] ?? '');
  if (!next) return;
  const name = enc.rival!.name || 'The rival';
  let moved = free || isOpen(s, next.id);
  if (!moved) {
    const roll = rollDice(1, 20, opts.rng)[0]!;
    const total = roll + Math.floor(enc.rival!.bonus ?? 5);
    const dc = rs.nodeDc(next, { encounter: enc, session: s });
    moved = total >= dc;
    if (!moved) pushLog(s, 'gm', 'rival-stuck', `RIVAL: ${name} fails to break ${next.name} (${total} vs DC ${dc}).`, { gmOnly: true, nodeId: next.id });
  }
  if (!moved) return;
  r.at = next.id;
  const seen = nodeState(s, next.id).discovered;
  if (next.id === path.at(-1)) {
    r.won = true;
    pushLog(s, 'warning', 'rival-won', `RIVAL: ${name} reaches ${seen ? next.name : 'their target'} first.`, { nodeId: next.id });
  } else {
    const left = path.length - 1 - path.indexOf(next.id);
    const goal = nodeState(s, path.at(-1)!).discovered ? getNode(enc, path.at(-1)!)!.name : 'their target';
    pushLog(s, 'warning', 'rival-move', `RIVAL: ${name} is ${left} node${left === 1 ? '' : 's'} from ${goal}.`, seen ? { nodeId: next.id } : {});
  }
}

/** The rival's move at the start of a round. */
function rivalTurn(enc: Encounter, s: Session, rs: Ruleset, opts: Opts) {
  const r = s.rival;
  if (!r || r.won || s.complete) return;
  if (s.round <= 1 + Math.max(0, Math.floor(enc.rival?.delay ?? 0))) return;
  if (r.stalled > 0) {
    r.stalled -= 1;
    pushLog(s, 'info', 'rival-stalled', `RIVAL: ${enc.rival!.name || 'The rival'} is still rebooting.`);
    return;
  }
  rivalStep(enc, s, rs, false, opts);
}

/**
 * Counter-hack the rival (a hack check against 10 + their bonus, +1 per earlier success).
 * Success: they lose a round and fall back a node. Failing by 5 or more: they trace you back, +1 heat.
 */
export function counterRival(enc: Encounter, session: Session, rs: Ruleset, check: CheckInput, opts: Opts = {}): { session: Session; result: CheckResult } {
  if (!session.rival || !enc.rival) throw new Error('There is no rival hacker');
  if (session.rival.won) throw new Error('The rival already got there');
  if (session.planning?.active) throw new Error('The run has not started yet');
  const s = clone(session);
  const h = activeHacker(s, check.actor);
  const r = s.rival!;
  const name = enc.rival.name || 'The rival';
  const result = rs.resolveCheck(check, rivalDc(enc, session));
  if (result.success) {
    const path = rivalPath(enc) ?? [];
    const i = path.indexOf(r.at);
    if (i > 0) r.at = path[i - 1]!;
    r.stalled += 1;
    r.knocks += 1;
    pushLog(s, 'success', 'rival-knocked', `COUNTER-HACK: ${h.name} knocks ${name} back a node. They lose a round. ${result.total} vs DC ${result.dc}.`);
  } else {
    recordFailure(s, h.id);
    pushLog(s, 'failure', 'rival-counter-fail', `COUNTER-HACK: ${name} shrugs off ${h.name}. ${result.total} vs DC ${result.dc}.`);
    if (result.margin <= -5) addHeat(enc, s, rs, 1, opts);
  }
  s.log.at(-1)!.publicText = s.log.at(-1)!.text.replace(/ \d+ vs DC \d+\.$/, '');
  return { session: s, result };
}
