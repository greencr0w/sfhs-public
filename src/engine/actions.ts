import { rollDice } from './dice';
import type { Rng } from './dice';
import type { Ruleset } from './ruleset';
import { getSetting } from './ruleset';
import { getNode } from './encounter';
import * as S from './session';
import { APPROACHES } from './types';
import { INTEL_USES } from './types';
import type { Boost, CheckInput, ConnectionType, Encounter, HackerState, IntelUse, RollMode, Session, ThreatState } from './types';

/**
 * Every change to a running session, as data. The same reducer runs in table
 * mode (in the browser) and in online play (on the server), so the server can
 * check who is allowed to do what before anything happens.
 */
export type Action =
  // Hacker actions (the GM may also take them, for any hacker)
  | { type: 'hack'; nodeId: string; check: CheckInput }
  | { type: 'password'; nodeId: string; text: string }
  | { type: 'solvePuzzle'; nodeId: string; answer: unknown }
  | { type: 'rootOpen'; nodeId: string }
  | { type: 'spotDecoy'; nodeId: string; check: CheckInput }
  | { type: 'useControl'; nodeId: string }
  | { type: 'threat'; nodeId: string; act: S.ThreatAction; check: CheckInput }
  | { type: 'threatHelp'; nodeId: string }
  | { type: 'search'; term: string }
  | { type: 'lockoutBypass'; check: CheckInput }
  | { type: 'traceFight'; check: CheckInput }
  | { type: 'disconnect' }
  | { type: 'purgeCopy'; nodeIds: string[]; check: CheckInput }
  | { type: 'cleanse'; check: CheckInput }
  | { type: 'assist'; check: CheckInput }
  | { type: 'talentRestore'; hackerId?: string }
  | { type: 'engineerBypass' }
  /** Techno-arcana (arcana.ts): Esper Sense or Detect Magic. */
  | { type: 'detectMagic' }
  /** Lock Breaker / Black Hat (Knock): suppress a seal on the node. */
  | { type: 'knock'; nodeId: string }
  /** Unravel Effect (Dispel Magic) at a rank; a stronger ward needs `check` (vs 10 + its rank). */
  | { type: 'dispel'; nodeId: string; slot?: number; check?: CheckInput }
  /** A check against a ward: find it (Investigation), identify it (Lore) or hack it by hand (Computers). */
  | { type: 'wardCheck'; nodeId: string; purpose: 'find' | 'identify' | 'unravel'; check: CheckInput }
  /** Speak or send a password at a ward. */
  | { type: 'wardWord'; nodeId: string; text: string }
  | { type: 'distract'; check: CheckInput; by?: string }
  | { type: 'scout'; check: CheckInput; by?: string }
  | { type: 'spendIntel'; use: IntelUse; nodeId?: string }
  | { type: 'counterRival'; check: CheckInput }
  // GM only
  | { type: 'nextRound' }
  | { type: 'gmUnlock'; nodeId: string; unlocked: boolean }
  | { type: 'gmDiscover'; nodeId: string; discovered: boolean }
  | { type: 'gmRoute'; nodeId: string; parentId: string; found: boolean }
  | { type: 'gmFire'; nodeId: string }
  | { type: 'gmArm'; nodeId: string; armed: boolean }
  | { type: 'gmThreat'; nodeId: string; patch: Partial<ThreatState> }
  | { type: 'gmClearLockout' }
  | { type: 'pause'; which: 'trace' | 'purge' | 'sweep'; paused: boolean }
  | { type: 'gmStopTrace' }
  | { type: 'gmExecutePurge' }
  | { type: 'gmCancelPurge' }
  | { type: 'gmRestoreData' }
  | { type: 'gmSetRoot'; root: boolean }
  | { type: 'gmConnection'; connection: ConnectionType }
  | { type: 'gmAddHacker'; name: string; intMod?: number; proficiency?: number }
  | { type: 'gmUpdateHacker'; hackerId: string; patch: Partial<Pick<HackerState, 'name' | 'intMod' | 'proficiency' | 'cp' | 'feedback' | 'role' | 'cls'>> }
  | { type: 'gmRemoveHacker'; hackerId: string }
  | { type: 'gmReconnect'; hackerId: string }
  | { type: 'gmNote'; text: string; gmOnly?: boolean }
  | { type: 'gmWard'; nodeId: string; patch: { sensed?: boolean; found?: boolean; identified?: boolean; ended?: boolean; suppressRounds?: number } }
  | { type: 'gmObjective'; id: string; done: boolean }
  | { type: 'gmComplete'; complete: boolean }
  | { type: 'gmHeat'; heat: number }
  | { type: 'gmAlert'; on: boolean }
  | { type: 'gmStartRun' }
  | { type: 'gmDrawComplication' }
  | { type: 'reset' };

export const HACKER_ACTIONS = new Set<Action['type']>([
  'hack',
  'password',
  'solvePuzzle',
  'rootOpen',
  'spotDecoy',
  'useControl',
  'threat',
  'threatHelp',
  'search',
  'lockoutBypass',
  'traceFight',
  'disconnect',
  'purgeCopy',
  'cleanse',
  'assist',
  'talentRestore',
  'engineerBypass',
  'detectMagic',
  'knock',
  'dispel',
  'wardCheck',
  'wardWord',
  'distract',
  'scout',
  'spendIntel',
  'counterRival',
]);

/** Spectators (party members who aren't hacking) may still talk the sysadmin into looking elsewhere. */
export const SPECTATOR_ACTIONS = new Set<Action['type']>(['distract', 'scout', 'spendIntel']);

export type Role = 'gm' | 'hacker' | 'spectator';

export interface ActionContext {
  role: Role;
  /** The hacker this person controls. Hackers can only act as themselves; the GM may pick any. */
  actor?: string;
  rng?: Rng;
  now?: number;
  /** Secret rolls: hackers may only ask the server to roll; their own totals are refused. */
  secretRolls?: boolean;
  /** One check per round for each hacker (online rooms, on unless the GM turns it off). */
  oneCheckPerRound?: boolean;
}

/**
 * Actions that use up a hacker's turn under "one check per round": every check,
 * every puzzle answer, plus the repeatable extras (help, talent restore, engineer bypass). Passwords,
 * root opens, controls, search and disconnect stay free.
 */
export const TURN_ACTIONS = new Set<Action['type']>([
  'hack',
  'solvePuzzle',
  'spotDecoy',
  'threat',
  'threatHelp',
  'lockoutBypass',
  'traceFight',
  'purgeCopy',
  'cleanse',
  'assist',
  'talentRestore',
  'engineerBypass',
  'detectMagic',
  'knock',
  'dispel',
  'wardCheck',
  'distract',
  'scout',
  'counterRival',
]);

export class ActionError extends Error {}

/** May this role take this action? */
export function allowed(role: Role, action: Action): boolean {
  if (role === 'gm') return true;
  if (role === 'hacker') return HACKER_ACTIONS.has(action.type);
  return SPECTATOR_ACTIONS.has(action.type);
}

function prepareCheck(rs: Ruleset, check: CheckInput, ctx: ActionContext, boost?: Boost | null): CheckInput {
  const mustRoll = check.request || (ctx.secretRolls && ctx.role !== 'gm');
  const base: CheckInput = { ...check, actor: ctx.role === 'gm' ? (check.actor ?? ctx.actor) : ctx.actor };
  if (!mustRoll) {
    if (typeof check.total !== 'number' || !Number.isFinite(check.total)) throw new ActionError('A check needs a total');
    return base;
  }
  let mode: RollMode = check.mode === 'advantage' || check.mode === 'disadvantage' ? check.mode : 'normal';
  let bonus = Number.isFinite(check.bonus) ? Math.max(-20, Math.min(30, Math.trunc(check.bonus!))) : 0;
  // The server rolls, so it adds edges itself (minigames, intel, complications). Players who roll their own add them on their screen.
  if (boost) {
    const adv = mode === 'advantage' || !!boost.advantage;
    const dis = mode === 'disadvantage' || !!boost.disadvantage;
    mode = adv && !dis ? 'advantage' : dis && !adv ? 'disadvantage' : 'normal';
    bonus += boost.bonus ?? 0;
  }
  const dice = rollDice(rs.diceForMode(mode), 20, ctx.rng);
  return { ...base, mode, bonus, dice, total: rs.totalFromDice(dice, bonus, mode), request: false };
}

function sanitizeCheck(check: CheckInput): CheckInput {
  const approach = check.approach && APPROACHES.includes(check.approach) ? check.approach : undefined;
  const { approach: _drop, modifiers, ...rest } = check;
  // Each situation modifier counts once: ticking "credentials" three times is not -15.
  const mods = Array.isArray(modifiers) ? [...new Set(modifiers.filter((m): m is string => typeof m === 'string'))] : undefined;
  return { ...rest, ...(mods ? { modifiers: mods } : {}), ...(approach ? { approach } : {}) };
}

/** Actions a hacker may still take while crashed or locked out. */
const OFFLINE_OK = new Set<Action['type']>(['cleanse']);

/** Actions aimed at one node. A hacker can only aim at nodes in their own view. */
function targetNode(action: Action): unknown {
  return 'nodeId' in action ? action.nodeId : undefined;
}

/**
 * What the player's screen would allow. The table-mode GM may do anything, but
 * an online hacker's client is not trusted, so the server checks these itself.
 */
function checkHackerReach(enc: Encounter, session: Session, action: Action, actor: string) {
  const h = session.hackers[actor]!;
  if (h.status !== 'connected' && !OFFLINE_OK.has(action.type)) throw new ActionError(`${h.name} is not connected`);
  const id = targetNode(action);
  if (id !== undefined) {
    // The same answer for "hidden" and "does not exist", so probing ids tells a player nothing.
    if (typeof id !== 'string' || !getNode(enc, id) || !S.nodeState(session, id).discovered) throw new ActionError('No such node');
    if (action.type === 'useControl' && !S.pathOpen(enc, session, id)) throw new ActionError('You cannot reach that node yet');
  }
}

/** Applies one action. Throws ActionError (or Error from the rules) when it can't happen. */
export function applyAction(enc: Encounter, session: Session, rs: Ruleset, action: Action, ctx: ActionContext): Session {
  if (!allowed(ctx.role, action)) throw new ActionError(ctx.role === 'spectator' ? 'Spectators can only watch (and distract the sysadmin)' : 'Only the GM can do that');
  if (ctx.role === 'hacker' && (!ctx.actor || !session.hackers[ctx.actor])) throw new ActionError('You are not a hacker in this session');
  if (ctx.role === 'hacker') checkHackerReach(enc, session, action, ctx.actor!);
  const limited = ctx.role === 'hacker' && !!ctx.oneCheckPerRound && TURN_ACTIONS.has(action.type);
  if (limited) {
    const wait = S.checkWait(enc, session, rs, ctx.actor!, ctx.now ?? Date.now());
    if (wait === Infinity) throw new ActionError('You have made your check this round. Wait for the GM to start the next round.');
    if (wait > 0) throw new ActionError(`You have made your check this round. Next check in ${Math.ceil(wait / 1000)} s.`);
  }
  let next = run(enc, session, rs, action, ctx);
  // Objectives tick after every action (the GM's "reopen" excepted, or it would complete again at once).
  if (action.type !== 'gmComplete' && action.type !== 'reset') next = S.updateObjectives(enc, next, rs, { now: ctx.now });
  if (limited && next === session) next = structuredClone(session);
  if (limited && next.hackers[ctx.actor!]) next.hackers[ctx.actor!]!.lastCheck = { round: session.round, at: ctx.now ?? Date.now() };
  return next;
}

function run(enc: Encounter, session: Session, rs: Ruleset, action: Action, ctx: ActionContext): Session {
  const o = { rng: ctx.rng, now: ctx.now ?? Date.now() };
  const actor = ctx.actor;
  const c = (check: CheckInput) => sanitizeCheck(prepareCheck(rs, check ?? ({} as CheckInput), ctx));
  switch (action.type) {
    case 'hack': {
      const boost = typeof action.nodeId === 'string' ? S.pendingBoost(session, action.nodeId) : null;
      return S.attemptHack(enc, session, rs, action.nodeId, sanitizeCheck(prepareCheck(rs, action.check ?? ({} as CheckInput), ctx, boost)), o).session;
    }
    case 'password':
      return S.enterPassword(enc, session, rs, action.nodeId, String(action.text ?? ''), actor);
    case 'detectMagic':
      return S.senseWards(enc, session, rs);
    case 'knock':
      return S.castOpen(enc, session, rs, action.nodeId);
    case 'dispel':
      return S.castDispel(enc, session, rs, action.nodeId, Number(action.slot) || 3, action.check ? c(action.check) : undefined);
    case 'wardCheck': {
      if (!['find', 'identify', 'unravel'].includes(action.purpose)) throw new ActionError('Unknown ward check');
      const ck = c(action.check);
      if (action.purpose === 'unravel') assertWardHack(enc, rs, ck);
      return S.wardCheck(enc, session, rs, action.nodeId, action.purpose, ck, o).session;
    }
    case 'wardWord':
      return S.speakWard(enc, session, rs, action.nodeId, String(action.text ?? ''));
    case 'gmWard':
      return S.gmSetWard(enc, session, action.nodeId, action.patch ?? {});
    case 'solvePuzzle':
      return S.solvePuzzle(enc, session, rs, String(action.nodeId), action.answer, actor, o);
    case 'rootOpen':
      return S.rootOpen(enc, session, rs, action.nodeId);
    case 'spotDecoy':
      return S.spotDecoy(enc, session, rs, action.nodeId, c(action.check)).session;
    case 'useControl':
      return S.useControl(enc, session, rs, action.nodeId, actor);
    case 'threat':
      if (!['attack', 'evade', 'process'].includes(action.act)) throw new ActionError('Unknown threat action');
      return S.threatAction(enc, session, rs, action.nodeId, action.act, c(action.check), o).session;
    case 'threatHelp':
      return S.threatHelp(enc, session, rs, action.nodeId, (actor && session.hackers[actor]?.name) || 'Support');
    case 'search':
      return S.search(enc, session, rs, String(action.term ?? '')).session;
    case 'lockoutBypass':
      return S.lockoutBypass(enc, session, rs, c(action.check)).session;
    case 'traceFight':
      return S.traceAction(enc, session, rs, c(action.check), o).session;
    case 'disconnect':
      return S.disconnect(session, rs, actor);
    case 'purgeCopy':
      return S.purgeCopy(
        enc,
        session,
        rs,
        (Array.isArray(action.nodeIds) ? action.nodeIds.map(String) : []).filter((id) => ctx.role !== 'hacker' || S.nodeState(session, id).discovered),
        c(action.check),
      ).session;
    case 'cleanse':
      return S.cleanseFeedback(session, rs, c(action.check)).session;
    case 'assist':
      return S.assistLead(enc, session, rs, c(action.check)).session;
    case 'talentRestore':
      return S.talentRestore(enc, session, rs, ctx.role === 'gm' && typeof action.hackerId === 'string' ? action.hackerId : actor, o);
    case 'engineerBypass':
      return S.engineerBypass(enc, session, rs, actor);
    case 'nextRound':
      return S.nextRound(enc, session, rs, o);
    case 'gmUnlock':
      return S.gmSetUnlocked(enc, session, rs, action.nodeId, !!action.unlocked);
    case 'gmRoute':
      return S.gmSetRouteFound(enc, session, rs, action.nodeId, String(action.parentId), !!action.found);
    case 'gmDiscover':
      return S.gmSetDiscovered(enc, session, rs, action.nodeId, !!action.discovered);
    case 'gmFire':
      return S.gmFireTrap(enc, session, rs, action.nodeId, o);
    case 'gmArm':
      return S.gmSetArmed(enc, session, action.nodeId, !!action.armed);
    case 'gmThreat':
      return S.gmSetThreat(enc, session, rs, action.nodeId, action.patch ?? {});
    case 'gmClearLockout':
      return S.gmClearLockout(session, rs);
    case 'pause':
      return S.setPaused(session, action.which === 'purge' || action.which === 'sweep' ? action.which : 'trace', !!action.paused, o.now);
    case 'gmStopTrace':
      return S.gmStopTrace(session, rs);
    case 'gmExecutePurge':
      return S.gmExecutePurge(enc, session, rs);
    case 'gmCancelPurge':
      return S.gmCancelPurge(session, rs);
    case 'gmRestoreData':
      return S.gmRestoreData(session, rs);
    case 'gmSetRoot':
      return S.gmSetRoot(session, rs, !!action.root);
    case 'gmConnection':
      if (!['basic', 'shallow', 'deep'].includes(action.connection)) throw new ActionError('Unknown connection type');
      return S.gmSetConnection(session, action.connection);
    case 'gmAddHacker':
      return S.gmAddHacker(session, rs, String(action.name || 'Hacker').slice(0, 40), action.intMod, action.proficiency);
    case 'gmUpdateHacker':
      return S.gmUpdateHacker(session, rs, action.hackerId, action.patch ?? {});
    case 'gmRemoveHacker':
      return S.gmRemoveHacker(session, action.hackerId);
    case 'gmReconnect':
      return S.gmReconnect(session, rs, action.hackerId);
    case 'gmNote':
      return S.gmNote(session, String(action.text ?? '').slice(0, 500), action.gmOnly);
    case 'distract': {
      const who = ctx.role === 'hacker' ? session.hackers[actor ?? '']?.name : typeof action.by === 'string' ? action.by : undefined;
      return S.distractAdmin(enc, session, rs, c(action.check), who ?? 'Someone', o).session;
    }
    case 'gmObjective':
      return S.gmSetObjective(enc, session, rs, String(action.id), !!action.done, o);
    case 'gmComplete':
      return S.gmSetComplete(enc, session, rs, !!action.complete, o);
    case 'gmHeat':
      return S.gmSetHeat(enc, session, rs, Number(action.heat), o);
    case 'gmAlert':
      return S.gmAlert(enc, session, rs, !!action.on, o);
    case 'scout': {
      const who = ctx.role === 'hacker' ? session.hackers[actor ?? '']?.name : typeof action.by === 'string' ? action.by : undefined;
      return S.scout(enc, session, rs, c(action.check), who ?? 'Someone', o).session;
    }
    case 'spendIntel':
      if (!INTEL_USES.includes(action.use)) throw new ActionError('Unknown use of intel');
      if (action.nodeId !== undefined && (typeof action.nodeId !== 'string' || (ctx.role !== 'gm' && !S.nodeState(session, action.nodeId).discovered))) throw new ActionError('No such node');
      return S.spendIntel(enc, session, rs, action.use, action.nodeId);
    case 'counterRival':
      return S.counterRival(enc, session, rs, c(action.check), o).session;
    case 'gmStartRun':
      return S.gmStartRun(enc, session, rs, o);
    case 'gmDrawComplication':
      return S.gmDrawComplication(enc, session, rs, o);
    case 'reset':
      return S.startSession(enc, rs);
    default:
      throw new ActionError('Unknown action');
  }
}

/** Situation box for hacking a ward without Black Hat running (Esper Genesis). */
export const NO_BLACK_HAT = 'no-black-hat';

/** How hand-hacking a ward works in this game: 'disadvantage' without Black Hat, 'blackhat' only with it, or 'kit' for anyone. */
export function wardHackMode(enc: Encounter, rs: Ruleset): 'disadvantage' | 'blackhat' | 'kit' {
  if (!rs.settings.some((d) => d.key === 'wardHack')) return 'kit';
  const v = getSetting<string>(rs, enc, 'wardHack');
  return v === 'blackhat' || v === 'kit' ? v : 'disadvantage';
}

function assertWardHack(enc: Encounter, rs: Ruleset, check: CheckInput) {
  if (wardHackMode(enc, rs) === 'blackhat' && check.modifiers?.includes(NO_BLACK_HAT)) throw new ActionError('Hacking a ward by hand needs Black Hat running in this game.');
}
