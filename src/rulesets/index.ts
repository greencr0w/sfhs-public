import type { Ruleset } from '../engine/ruleset';
import { esperGenesis } from './esper-genesis';
import { esperGenesisMtg } from './esper-genesis-mtg';
import { starfinder1e } from './starfinder-1e';

/** Every ruleset the app ships. Add new game systems here; the contract tests pick them up. */
export const RULESETS: Ruleset[] = [esperGenesis, esperGenesisMtg, starfinder1e];

export const DEFAULT_RULESET_ID = esperGenesis.id;

/** Finds the ruleset an encounter was built with. Versions must match exactly. */
export function findRuleset(id: string, version?: number): Ruleset | undefined {
  return RULESETS.find((r) => r.id === id && (version === undefined || r.version === version));
}

export function requireRuleset(id: string, version?: number): Ruleset {
  const r = findRuleset(id, version);
  if (!r) throw new Error(`Ruleset ${id}${version !== undefined ? ` v${version}` : ''} is not installed`);
  return r;
}
