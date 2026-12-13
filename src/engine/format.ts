import { readPuzzle } from './puzzle';
import { COMPLICATIONS } from './complications';
import { readWard } from './arcana';
import { ENCOUNTER_FORMAT_VERSION, validateGraph } from './encounter';
import { CONTROL_EFFECT_KINDS, NODE_TYPES, OBJECTIVE_KINDS, REWARD_KINDS, TRAP_TRIGGERS, isCountermeasure } from './types';
import type { ControlEffect, Encounter, NetNode, NodeType, Objective, ObjectiveKind, Reward, RewardKind, TrapTrigger } from './types';

export const EXPORT_KIND_ENCOUNTER = 'eghs-encounter';
export const EXPORT_KIND_LIBRARY = 'eghs-library';

export interface EncounterFile {
  kind: typeof EXPORT_KIND_ENCOUNTER;
  formatVersion: number;
  exportedAt: string;
  app: string;
  encounter: Encounter;
}

export interface LibraryFile {
  kind: typeof EXPORT_KIND_LIBRARY;
  formatVersion: number;
  exportedAt: string;
  app: string;
  encounters: Encounter[];
}

export const APP_ID = 'eg-hacking-sim';

export function exportEncounter(enc: Encounter, now = new Date()): string {
  const file: EncounterFile = {
    kind: EXPORT_KIND_ENCOUNTER,
    formatVersion: ENCOUNTER_FORMAT_VERSION,
    exportedAt: now.toISOString(),
    app: APP_ID,
    encounter: enc,
  };
  return JSON.stringify(file, null, 2);
}

export function exportLibrary(encs: Encounter[], now = new Date()): string {
  const file: LibraryFile = {
    kind: EXPORT_KIND_LIBRARY,
    formatVersion: ENCOUNTER_FORMAT_VERSION,
    exportedAt: now.toISOString(),
    app: APP_ID,
    encounters: encs,
  };
  return JSON.stringify(file, null, 2);
}

export class ImportError extends Error {}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, field: string): string => {
  if (typeof v !== 'string') throw new ImportError(`${field} should be text`);
  return v;
};
const num = (v: unknown, field: string): number => {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new ImportError(`${field} should be a number`);
  return v;
};
const bool = (v: unknown, field: string, fallback: boolean): boolean => {
  if (v === undefined) return fallback;
  if (typeof v !== 'boolean') throw new ImportError(`${field} should be true or false`);
  return v;
};

function readTrigger(v: unknown, at: string): TrapTrigger | null {
  if (v == null) return null;
  if (typeof v !== 'string' || !(TRAP_TRIGGERS as string[]).includes(v)) throw new ImportError(`${at} has an unknown trigger`);
  return v as TrapTrigger;
}

function readNode(raw: unknown, i: number): NetNode {
  if (!isObj(raw)) throw new ImportError(`Node ${i + 1} is not an object`);
  const at = `Node ${i + 1}`;
  const type = str(raw.type, `${at} type`);
  if (!(NODE_TYPES as readonly string[]).includes(type)) throw new ImportError(`${at} has unknown type "${type}"`);
  const pos = isObj(raw.position) ? raw.position : { x: 0, y: 0 };
  return {
    id: str(raw.id, `${at} id`),
    type: type as NodeType,
    name: typeof raw.name === 'string' ? raw.name : type,
    tier: num(raw.tier ?? 0, `${at} tier`),
    customDc: raw.customDc == null ? null : num(raw.customDc, `${at} customDc`),
    skill: raw.skill == null ? null : str(raw.skill, `${at} skill`),
    content: typeof raw.content === 'string' ? raw.content : '',
    password: raw.password == null ? null : str(raw.password, `${at} password`),
    locked: bool(raw.locked, `${at} locked`, type !== 'entry'),
    visibleAtStart: bool(raw.visibleAtStart, `${at} visibleAtStart`, type === 'entry'),
    hidden: bool(raw.hidden, `${at} hidden`, false),
    armed: bool(raw.armed, `${at} armed`, isCountermeasure(type as NodeType)),
    guards: Array.isArray(raw.guards) ? raw.guards.map((g, j) => str(g, `${at} guard ${j + 1}`)) : [],
    trigger: readTrigger(raw.trigger, at),
    variant: raw.variant == null ? null : str(raw.variant, `${at} variant`),
    membersOnly: bool(raw.membersOnly, `${at} membersOnly`, false),
    ...(readPuzzle(raw.puzzle) ? { puzzle: readPuzzle(raw.puzzle) } : {}),
    ...(readWard(raw.ward) ? { ward: readWard(raw.ward) } : {}),
    position: { x: num(pos.x ?? 0, `${at} x`), y: num(pos.y ?? 0, `${at} y`) },
    parentId: raw.parentId == null ? null : str(raw.parentId, `${at} parentId`),
    ...(Array.isArray(raw.extraParentIds) && raw.extraParentIds.length
      ? { extraParentIds: raw.extraParentIds.map((g, j) => str(g, `${at} route ${j + 2}`)) }
      : {}),
    ...(Array.isArray(raw.hiddenRoutes) && raw.hiddenRoutes.length
      ? { hiddenRoutes: raw.hiddenRoutes.map((g, j) => str(g, `${at} secret route ${j + 1}`)) }
      : {}),
    ...(Array.isArray(raw.requires) && raw.requires.length ? { requires: raw.requires.map((g, j) => str(g, `${at} requires ${j + 1}`)) } : {}),
    ...(raw.lockoutScope === 'section' ? { lockoutScope: 'section' as const } : {}),
    ...readEffects(raw.effects, at),
  };
}

function readEffects(raw: unknown, at: string): { effects?: ControlEffect[] } {
  if (!Array.isArray(raw)) return {};
  const list: ControlEffect[] = [];
  raw.forEach((e, j) => {
    if (!isObj(e)) throw new ImportError(`${at} effect ${j + 1} is not an object`);
    const kind = str(e.kind, `${at} effect ${j + 1} kind`);
    if (!(CONTROL_EFFECT_KINDS as readonly string[]).includes(kind)) throw new ImportError(`${at} effect ${j + 1} has unknown kind "${kind}"`);
    list.push({ kind: kind as ControlEffect['kind'], nodeId: str(e.nodeId, `${at} effect ${j + 1} node`) });
  });
  return list.length ? { effects: list } : {};
}

/** Upgrades an older encounter object to the current format. Add a step per version. */
export function migrateEncounter(raw: Record<string, unknown>): Record<string, unknown> {
  const v = typeof raw.formatVersion === 'number' ? raw.formatVersion : 1;
  if (v > ENCOUNTER_FORMAT_VERSION) {
    throw new ImportError(`This file is from a newer version of the app (format ${v}). Update the app to open it.`);
  }
  const out = { ...raw };
  // v1 is the first format; future migrations go here, e.g. if (v < 2) { ... }
  out.formatVersion = ENCOUNTER_FORMAT_VERSION;
  return out;
}

function readRewards(v: unknown, at: string): { rewards?: Reward[] } {
  if (!Array.isArray(v)) return {};
  const rewards: Reward[] = [];
  for (const [j, r] of v.slice(0, 20).entries()) {
    if (!isObj(r)) throw new ImportError(`${at} reward ${j + 1} is not an object`);
    const kind = typeof r.kind === 'string' && (REWARD_KINDS as string[]).includes(r.kind) ? (r.kind as RewardKind) : 'note';
    const text = typeof r.text === 'string' ? r.text.slice(0, 4000) : '';
    const title = typeof r.title === 'string' && r.title.trim() ? r.title.slice(0, 120) : undefined;
    rewards.push({ kind, ...(title ? { title } : {}), text });
  }
  return rewards.length ? { rewards } : {};
}

/** Objectives, payload, heat and sweep: all optional, all checked. */
function readGoal(m: Record<string, unknown>): Partial<Encounter> {
  const out: Partial<Encounter> = {};
  if (Array.isArray(m.objectives)) {
    const seen = new Set<string>();
    const list: Objective[] = [];
    for (const [i, raw] of m.objectives.slice(0, 20).entries()) {
      if (!isObj(raw)) throw new ImportError(`Objective ${i + 1} is not an object`);
      const id = str(raw.id, `Objective ${i + 1} id`);
      const kind = str(raw.kind, `Objective ${i + 1} kind`);
      if (!(OBJECTIVE_KINDS as string[]).includes(kind)) throw new ImportError(`Objective ${i + 1} has unknown kind "${kind}"`);
      if (seen.has(id)) continue;
      seen.add(id);
      list.push({
        id,
        kind: kind as ObjectiveKind,
        ...(typeof raw.nodeId === 'string' ? { nodeId: raw.nodeId } : {}),
        ...(typeof raw.label === 'string' && raw.label.trim() ? { label: raw.label.slice(0, 200) } : {}),
        ...(raw.hidden === true ? { hidden: true } : {}),
        ...readRewards(raw.rewards, `Objective ${i + 1}`),
      });
    }
    if (list.length) out.objectives = list;
  }
  if (m.objectiveMode === 'any') out.objectiveMode = 'any';
  if (m.requireJackOut === true) out.requireJackOut = true;
  if (typeof m.payload === 'string' && m.payload.trim()) out.payload = m.payload.slice(0, 4000);
  const count = (v: unknown, max: number) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.min(max, Math.floor(v)) : undefined);
  const heat = count(m.heatLimit, 99);
  if (heat) out.heatLimit = heat;
  const sweep = count(m.sweepRounds, 99);
  if (sweep) out.sweepRounds = sweep;
  const dc = count(m.sweepDc, 40);
  if (dc) out.sweepDc = dc;
  if (m.resecure === true) out.resecure = true;
  return { ...out, ...readExtras(m) };
}

/** Timing bar, heist planning, complications deck and rival hacker: all optional, all off unless set. */
function readExtras(m: Record<string, unknown>): Partial<Encounter> {
  const out: Partial<Encounter> = {};
  const int = (v: unknown, lo: number, hi: number, dflt: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.floor(v))) : dflt);
  if (m.timingBar === true) out.timingBar = true;
  if (isObj(m.planning) && int(m.planning.rolls, 0, 10, 0) > 0) out.planning = { rolls: int(m.planning.rolls, 1, 10, 3), dc: int(m.planning.dc, 1, 40, 12) };
  if (isObj(m.complications)) {
    const ids = new Set(COMPLICATIONS.map((c) => c.id));
    const cards = Array.isArray(m.complications.cards) ? m.complications.cards.filter((c): c is string => typeof c === 'string' && ids.has(c)) : [];
    out.complications = { every: int(m.complications.every, 0, 20, 0), ...(cards.length ? { cards: [...new Set(cards)] } : {}) };
  }
  if (isObj(m.rival)) {
    const r = m.rival;
    out.rival = {
      name: typeof r.name === 'string' && r.name.trim() ? r.name.slice(0, 40) : 'Rival',
      bonus: int(r.bonus, -5, 20, 5),
      ...(typeof r.targetId === 'string' ? { targetId: r.targetId } : {}),
      ...(r.delay !== undefined ? { delay: int(r.delay, 0, 20, 0) } : {}),
    };
  }
  return out;
}

export function readEncounter(raw: unknown): Encounter {
  if (!isObj(raw)) throw new ImportError('Encounter is not an object');
  const m = migrateEncounter(raw);
  if (!Array.isArray(m.nodes)) throw new ImportError('Encounter has no node list');
  if (!isObj(m.ruleset)) throw new ImportError('Encounter has no ruleset');
  const now = new Date().toISOString();
  const settings: Encounter['settings'] = {};
  if (isObj(m.settings)) {
    for (const [k, v] of Object.entries(m.settings)) {
      if (typeof v === 'number' || typeof v === 'boolean' || typeof v === 'string') settings[k] = v;
    }
  }
  const enc: Encounter = {
    formatVersion: ENCOUNTER_FORMAT_VERSION,
    id: str(m.id, 'Encounter id'),
    name: typeof m.name === 'string' ? m.name : 'Imported network',
    ruleset: { id: str(m.ruleset.id, 'Ruleset id'), version: num(m.ruleset.version, 'Ruleset version') },
    nodes: m.nodes.map(readNode),
    settings,
    failureThreshold: num(m.failureThreshold ?? 3, 'Failure threshold'),
    showDcsToPlayers: bool(m.showDcsToPlayers, 'showDcsToPlayers', false),
    createdAt: typeof m.createdAt === 'string' ? m.createdAt : now,
    updatedAt: typeof m.updatedAt === 'string' ? m.updatedAt : now,
    ...(typeof m.description === 'string' && m.description ? { description: m.description.slice(0, 2000) } : {}),
    ...(m.tutorial === true ? { tutorial: true } : {}),
    ...readGoal(m),
  };
  const problems = validateGraph(enc);
  if (problems.length) throw new ImportError(`"${enc.name}" is not a valid network: ${problems.join('; ')}`);
  return enc;
}

/** Parses an exported file (single encounter or library). Throws ImportError with a readable message. */
export function importFile(text: string): Encounter[] {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new ImportError('The file is not valid JSON');
  }
  if (!isObj(data)) throw new ImportError('The file is not an encounter export');
  if (data.kind === EXPORT_KIND_ENCOUNTER) return [readEncounter(data.encounter)];
  if (data.kind === EXPORT_KIND_LIBRARY) {
    if (!Array.isArray(data.encounters)) throw new ImportError('The library file has no encounters');
    return data.encounters.map(readEncounter);
  }
  // A bare encounter object is accepted too.
  if (Array.isArray(data.nodes)) return [readEncounter(data)];
  throw new ImportError('The file is not an encounter export');
}
