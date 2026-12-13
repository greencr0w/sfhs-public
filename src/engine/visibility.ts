import { getNode, isSecretRoute, parentsOf, routeKey } from './encounter';
import { attemptBlock, liveParents, lockoutSection, nodeDcNow, planningRules, revealCandidates, rivalDc, rivalPath, canRootOpen, canSearch, classOptions, daemonActive, dynamicHacking, goalMet, guardedIds, heatLimit, leadId, nodeState, objectiveLabel, objectivesOf, sweepDc } from './session';
import { puzzleView } from './puzzle';
import { wardHackMode } from './actions';
import { wardView } from './arcana';
import type { WardView } from './arcana';
import type { PuzzleView } from './puzzle';
import { getSetting } from './ruleset';
import type { Ruleset, SituationModifier } from './ruleset';
import { isCountermeasure } from './types';
import type { Boost, ControlEffect, ConnectionType, Countdown, Reward, Encounter, HackerState, LogEntry, NetNode, NodeType, Position, Puzzle, Session, ThreatState, TrapTrigger } from './types';

/** GM-only facts about a node. Never present in a player's view. */
export interface GmNodeInfo {
  discovered: boolean;
  /** Name of the Fake Shell feeding a decoy, if the hacker is in one. */
  decoyOf: string | null;
  armed: boolean;
  disarmed: boolean;
  fired: boolean;
  hidden: boolean;
  membersOnly: boolean;
  password: string | null;
  trigger: TrapTrigger | null;
  guards: string[];
  /** The real content (the player may be seeing decoy text). */
  content: string;
  /** The whole puzzle, answer included. */
  puzzle?: Puzzle;
  /** Secret routes into this node: parent id and whether the hackers have found it. */
  secretRoutes?: { parentId: string; found: boolean }[];
  /** Control effects on other nodes. */
  effects?: ControlEffect[];
}

/** One node as a viewer may see it. */
export interface ViewNode {
  id: string;
  type: NodeType;
  name: string;
  tier: number;
  variant: string | null;
  /** Only when DCs are visible to this viewer. */
  dc?: number;
  /** Only once open (or decoy text inside a Fake Shell). */
  content?: string;
  unlocked: boolean;
  /** Parent, only if the parent is also visible. */
  parentId: string | null;
  /** Other visible routes in (converging routes). Omitted when none. Secret routes only once found (the GM sees all). */
  extraParentIds?: string[];
  /** Nodes that must be open before this one can be attempted (only those this viewer can see). */
  requires?: string[];
  position: Position;
  /** True if the hacker could attempt it now. */
  hackable: boolean;
  /** Skill or tool id for skill nodes. */
  skill: string | null;
  /** Root access can open it without a check. */
  rootOpenable: boolean;
  erased: boolean;
  destroyed: boolean;
  threat?: ThreatState;
  /** The puzzle as this viewer may see it: never the answer, only what hints revealed. */
  puzzle?: PuzzleView & { workable: boolean };
  /** An edge waiting for the next check here (edge puzzle, intel). */
  edge?: Boost;
  /** DC change from intel or complications. */
  dcMod?: number;
  /** A ward on this node, once players know it is there (the GM always sees it, password included). */
  ward?: WardView;
  /** A barrier seal stops any hack here right now (players can tell: nothing gets through). */
  warded?: boolean;
  gm?: GmNodeInfo;
}

export interface ViewCountdown extends Countdown {
  nodeName: string;
  dc?: number;
}

export interface View {
  gm: boolean;
  encounterName: string;
  rulesetId: string;
  nodes: ViewNode[];
  log: LogEntry[];
  failures: number;
  failureThreshold: number;
  showDcs: boolean;
  root: boolean;
  rank: 'visitor' | 'member';
  daemonActive: boolean;
  lockout: { nodeName: string; dc?: number; /** Section lockout: only these nodes are frozen. */ section?: string[] } | null;
  trace: ViewCountdown | null;
  purge: (ViewCountdown & { copyUsed: boolean }) | null;
  copied: { id: string; name: string; content: string }[];
  round: number;
  connection: ConnectionType;
  hackers: HackerState[];
  canSearch: boolean;
  /** How hand-hacking a ward works here (Esper Genesis setting; 'kit' elsewhere). */
  wardHack: 'disadvantage' | 'blackhat' | 'kit';
  timeMode: 'rounds' | 'seconds';
  /** Situation modifiers the hacker can tick. */
  modifiers: SituationModifier[];
  threatsAtTable: boolean;
  /** Players' log lines hide totals and DCs; the server rolls for hackers. */
  secretRolls: boolean;
  /** Each hacker gets one check per round. */
  oneCheckPerRound: boolean;
  /** Dynamic Hacking is on: lead and support hackers, approaches. */
  dynamic: boolean;
  leadId?: string;
  /** DC reduction waiting for the lead's next check. */
  assist: number;
  classOptions: boolean;
  /** The run's goals. Hidden ones read "???" for players until done. */
  objectives: ViewObjective[];
  objectiveMode: 'all' | 'any';
  /** Goal reached but the hackers still have to jack out. */
  awaitingJackOut: boolean;
  complete: { at: string; round: number } | null;
  /** Players get it once the run is complete; the GM always. */
  payload?: string;
  /** Heat meter, when the network has a heat limit. */
  heat: { value: number; limit: number } | null;
  alert: { at: string; cause: 'heat' | 'sweep' | 'gm' } | null;
  /** The sysadmin sweep countdown, with the DC to distract them. */
  sweep: { unit: 'rounds' | 'seconds'; remaining: number; endsAt: number | null; paused: boolean; dc: number; distractions: number } | null;
  /** When the run started (signal trace boards reroute on this clock). */
  startedAt: string;
  /** Hack checks show a timing bar: stop it in the sweet spot for advantage. */
  timingBar: boolean;
  /** Heist planning, while it lasts. */
  planning: { active: boolean; rollsLeft: number; intel: number; dc: number; canReveal: boolean } | null;
  /** Complications drawn so far (latest last), and how many are left in the pile. */
  deck: { drawn: { card: string; round: number; text: string }[]; left: number; every: number } | null;
  /** A complication waiting for the next hack check. */
  nextCheck: Boost | null;
  /** The rival hacker. Players see where they are only once that node is known. */
  /** Passwords the hackers have used successfully, to try elsewhere. */
  knownPasswords?: string[];
  rival: { name: string; steps: number; stepsLeft: number; won: boolean; stalled: number; dc: number; at?: string; targetName?: string } | null;
}

export interface ViewObjective {
  id: string;
  label: string;
  done: boolean;
  /** GM only: hidden from players until done. */
  hidden?: boolean;
  /** GM only: the GM ticks this one by hand. */
  manual?: boolean;
  /** The node it is about (GM only while the goal is hidden). */
  nodeId?: string;
  /** Loot, lore and so on: players get them once the goal is done; the GM always. */
  rewards?: Reward[];
}

/** Kept for stage 1 callers. */
export type PlayerView = View;
export type PublicNode = ViewNode;

const DECOY_TEXT = '[file index loaded]';

/** Log text that gives a DC away: a check result ("17 vs DC 15") or a threat's "(integrity 12, DC 18)". */
const DC_IN_TEXT = /\bvs DC \d+|, DC \d+\)/;

/** A log line without its check result: "dir holds. 12 vs DC 15, failed by 3." becomes "dir holds." */
export function stripDc(text: string): string {
  return text
    .replace(/ ?\(-?\d+ vs DC \d+[^)]*\)/g, '')
    .replace(/ ?-?\d+ vs DC \d+(?:[,;][^.]*)?\.?/g, '')
    .replace(/, DC \d+\)/g, ')')
    .trim();
}

/**
 * Builds what one viewer may see. With gm=false this is the player's copy:
 * passwords, undiscovered nodes, hidden DCs, locked or erased content, decoy
 * status and GM-only log lines never appear in it. In online play (stage 3)
 * the server sends players only this object.
 */
export function buildView(enc: Encounter, session: Session, ruleset: Ruleset, opts: { gm?: boolean; secretRolls?: boolean; oneCheckPerRound?: boolean } = {}): View {
  const gm = !!opts.gm;
  const secret = !!opts.secretRolls;
  const showDcs = gm || enc.showDcsToPlayers || session.showAllDcs;
  const visible = new Set(enc.nodes.filter((n) => gm || nodeState(session, n.id).discovered).map((n) => n.id));
  const ctx = { encounter: enc, session };

  const nodes: ViewNode[] = enc.nodes
    .filter((n) => visible.has(n.id))
    .map((n) => {
      const ns = nodeState(session, n.id);
      const v: ViewNode = {
        id: n.id,
        type: n.type,
        name: n.name,
        tier: n.tier,
        variant: n.type === 'alarm' && !gm ? null : n.variant,
        unlocked: ns.unlocked,
        parentId: n.parentId && visible.has(n.parentId) ? n.parentId : null,
        ...extraRoutes(n, visible, gm ? undefined : session),
        ...((n.requires ?? []).some((r) => visible.has(r)) ? { requires: n.requires!.filter((r) => visible.has(r)) } : {}),
        position: { ...n.position },
        hackable: ns.discovered && attemptBlock(enc, session, n.id) === null,
        skill: n.type === 'skill' ? n.skill : null,
        rootOpenable: ns.discovered && canRootOpen(enc, session, n.id),
        erased: !!ns.erased,
        destroyed: !!ns.destroyed,
      };
      if (showDcs && n.type !== 'entry') v.dc = nodeDcNow(enc, session, ruleset, n);
      if (ns.edge && !ns.unlocked) v.edge = { ...ns.edge };
      if (ns.dcMod && !ns.unlocked) v.dcMod = ns.dcMod;
      if (ns.unlocked && !ns.erased) {
        if (ns.decoy) v.content = getNode(enc, ns.decoy)?.content || DECOY_TEXT;
        else if (n.content) v.content = n.content;
      }
      if (n.type === 'threat' && session.threats[n.id]) v.threat = { ...session.threats[n.id]! };
      if (n.puzzle && n.locked && !isCountermeasure(n.type)) {
        const block = attemptBlock(enc, session, n.id);
        v.puzzle = { ...puzzleView(n.puzzle, ns), workable: ns.discovered && (block === null || block === 'puzzle') };
      }
      const wv = wardView(n, session, gm);
      if (wv) v.ward = wv;
      if (ns.discovered && attemptBlock(enc, session, n.id) === 'warded') v.warded = true;
      if (gm) {
        v.gm = {
          discovered: ns.discovered,
          decoyOf: ns.decoy ? (getNode(enc, ns.decoy)?.name ?? null) : null,
          armed: n.armed,
          disarmed: !!ns.disarmed,
          fired: !!ns.fired,
          hidden: n.hidden,
          membersOnly: n.membersOnly,
          password: n.password,
          trigger: isCountermeasure(n.type) ? (n.trigger ?? ruleset.defaultTrigger[n.type] ?? 'fail') : null,
          guards: isCountermeasure(n.type) ? guardedIds(enc, n) : [],
          content: n.content,
          ...(n.puzzle ? { puzzle: structuredClone(n.puzzle) } : {}),
          ...(n.hiddenRoutes?.some((p) => isSecretRoute(n, p))
            ? { secretRoutes: n.hiddenRoutes.filter((p) => isSecretRoute(n, p)).map((p) => ({ parentId: p, found: !!session.routesFound?.includes(routeKey(p, n.id)) })) }
            : {}),
          ...(n.effects?.length ? { effects: n.effects.map((e) => ({ ...e })) } : {}),
        };
        if (!ns.discovered) v.hackable = false;
      }
      return v;
    });

  const countdown = (c: Countdown | null): ViewCountdown | null => {
    if (!c) return null;
    const node = getNode(enc, c.nodeId);
    const out: ViewCountdown = { ...c, nodeName: node?.name ?? '?' };
    if (showDcs && node) out.dc = ruleset.nodeDc(node, ctx);
    return out;
  };
  const lockNode = session.lockout ? getNode(enc, session.lockout.nodeId) : undefined;
  const timeSetting = enc.settings.timeMode ?? ruleset.settings.find((s) => s.key === 'timeMode')?.default;

  return {
    gm,
    encounterName: enc.name,
    rulesetId: enc.ruleset.id,
    nodes,
    log: session.log
      .filter((l) => gm || !l.gmOnly)
      .map((l) => {
        const { publicText, ...rest } = l;
        if (gm) return rest;
        if (secret && publicText) return { ...rest, text: publicText };
        // Check results name the DC ("17 vs DC 15"). With DCs hidden, one failure would give it away.
        if (!showDcs && DC_IN_TEXT.test(l.text)) return { ...rest, text: publicText ?? stripDc(l.text) };
        return rest;
      }),
    failures: session.failures,
    failureThreshold: enc.failureThreshold,
    showDcs,
    root: session.root,
    rank: session.rank,
    daemonActive: daemonActive(enc, session),
    lockout: lockNode
      ? {
          nodeName: lockNode.name,
          ...(showDcs ? { dc: ruleset.nodeDc(lockNode, ctx) } : {}),
          ...(lockNode.lockoutScope === 'section' ? { section: [...lockoutSection(enc, lockNode)].filter((id) => visible.has(id)) } : {}),
        }
      : null,
    ...(session.knownPasswords?.length ? { knownPasswords: [...session.knownPasswords] } : {}),
    trace: countdown(session.trace),
    purge: session.purge ? { ...countdown(session.purge)!, copyUsed: session.purge.copyUsed } : null,
    copied: session.copied.map((id) => {
      const n = getNode(enc, id);
      return { id, name: n?.name ?? '?', content: n?.content ?? '' };
    }),
    round: session.round,
    connection: session.connection,
    hackers: Object.values(session.hackers).map((h) => ({ ...h })),
    canSearch: canSearch(enc, session),
    wardHack: wardHackMode(enc, ruleset),
    timeMode: timeSetting === 'seconds' ? 'seconds' : 'rounds',
    modifiers: ruleset.modifiers(enc),
    threatsAtTable: ruleset.settings.some((s) => s.key === 'threatsAtTable') && !!getSetting<boolean>(ruleset, enc, 'threatsAtTable'),
    secretRolls: secret,
    oneCheckPerRound: !!opts.oneCheckPerRound,
    dynamic: dynamicHacking(ruleset, enc),
    leadId: leadId(session),
    assist: session.assist ?? 0,
    classOptions: classOptions(ruleset, enc),
    ...objectivesView(enc, session, gm),
    heat: heatLimit(enc) ? { value: session.heat ?? 0, limit: heatLimit(enc) } : null,
    alert: session.alert ?? null,
    sweep: session.sweep ? { ...session.sweep, dc: sweepDc(enc, session) } : null,
    startedAt: session.startedAt,
    timingBar: !!enc.timingBar,
    planning: planningView(enc, session),
    deck: session.deck && enc.complications ? { drawn: session.deck.drawn.slice(-6), left: session.deck.pile.length, every: Math.floor(enc.complications.every ?? 0) } : null,
    nextCheck: session.nextCheck ? { ...session.nextCheck } : null,
    rival: rivalView(enc, session, gm),
  };
}

function planningView(enc: Encounter, session: Session): View['planning'] {
  const rules = planningRules(enc);
  if (!rules || !session.planning) return null;
  return { ...session.planning, dc: rules.dc, canReveal: revealCandidates(enc, session).length > 0 };
}

function rivalView(enc: Encounter, session: Session, gm: boolean): View['rival'] {
  const r = session.rival;
  const path = rivalPath(enc);
  if (!r || !enc.rival || !path) return null;
  const known = (id: string) => gm || nodeState(session, id).discovered;
  const target = getNode(enc, path.at(-1)!);
  return {
    name: enc.rival.name || 'Rival',
    steps: path.length - 1,
    stepsLeft: Math.max(0, path.length - 1 - path.indexOf(r.at)),
    won: r.won,
    stalled: r.stalled,
    dc: rivalDc(enc, session),
    ...(known(r.at) ? { at: r.at } : {}),
    ...(target && known(target.id) ? { targetName: target.name } : {}),
  };
}

function objectivesView(enc: Encounter, session: Session, gm: boolean) {
  const done = new Set(session.objectivesDone ?? []);
  const objectives: ViewObjective[] = objectivesOf(enc).map((o) => {
    const ok = done.has(o.id);
    const v: ViewObjective = { id: o.id, label: !gm && o.hidden && !ok ? '???' : objectiveLabel(enc, o), done: ok };
    if (o.nodeId && (gm || !o.hidden || ok)) v.nodeId = o.nodeId;
    // Blank entries (just added in the editor) are left out.
    const rewards = (o.rewards ?? []).filter((r) => r.text.trim() || r.title?.trim());
    if (rewards.length && (gm || ok)) v.rewards = rewards.map((r) => ({ ...r }));
    if (gm) {
      if (o.hidden) v.hidden = true;
      if (o.kind === 'gm') v.manual = true;
    }
    return v;
  });
  const complete = session.complete ?? null;
  const payload = enc.payload?.trim();
  return {
    objectives,
    objectiveMode: enc.objectiveMode === 'any' ? ('any' as const) : ('all' as const),
    awaitingJackOut: !complete && !!enc.requireJackOut && goalMet(enc, session),
    complete,
    ...(payload && (gm || complete) ? { payload } : {}),
  };
}

/** The player's copy of the game. */
export function playerView(enc: Encounter, session: Session, ruleset: Ruleset, opts: { secretRolls?: boolean } = {}): View {
  return buildView(enc, session, ruleset, { gm: false, secretRolls: opts.secretRolls });
}

/** A node's other routes in that this viewer can see. Players don't see secret routes until found. */
function extraRoutes(n: NetNode, visible: Set<string>, player?: Session): { extraParentIds?: string[] } {
  const live = player ? liveParents(n, player) : parentsOf(n);
  const extra = (n.extraParentIds ?? []).filter((p) => p !== n.parentId && visible.has(p) && live.includes(p));
  return extra.length ? { extraParentIds: extra } : {};
}
