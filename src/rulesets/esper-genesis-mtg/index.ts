import { wardDc } from '../../engine/arcana';
import type { Ruleset, TierDef } from '../../engine/ruleset';
import { getSetting, tierDef } from '../../engine/ruleset';
import { daemonActive } from '../../engine/session';
import type { Encounter, NetNode, Session } from '../../engine/types';
import { esperGenesis } from '../esper-genesis';

/**
 * Esper Genesis with the Master Technician's Guide device rules as a preset:
 * devices are rated 0 to 4, each rating has a firewall value, and the hacking
 * DC is 10 + firewall + rating (11, 13, 16, 18, 20). Admin or owner rank (root
 * here) is 5 harder. Everything else (checks, countermeasures, homebrew) is the
 * same as the main Esper Genesis ruleset. Described in our own words.
 */

const FIREWALL = [1, 2, 4, 5, 6];
const EXAMPLES = ['Basic device', 'Personal device', 'Business system', 'Secure facility', 'Military or AI-grade system'];

const TIERS: TierDef[] = EXAMPLES.map((example, rating) => ({
  tier: rating,
  label: `Rating ${rating}`,
  example: `${example} (firewall ${FIREWALL[rating]})`,
  dc: 10 + FIREWALL[rating]! + rating,
  rootThreshold: rating === 0 ? 0 : 5,
}));

function securityBonus(node: NetNode, encounter: Encounter, session: Session | undefined): number {
  if (node.type === 'security') return 0;
  const active = session ? daemonActive(encounter, session) : encounter.nodes.some((n) => n.type === 'security');
  return active ? getSetting<number>(esperGenesisMtg, encounter, 'securityBonus') : 0;
}

export const esperGenesisMtg: Ruleset = {
  ...esperGenesis,
  id: 'esper-genesis-mtg',
  version: 1,
  name: "Esper Genesis (MTG device ratings)",
  minTier: 0,
  maxTier: 4,
  tiers: TIERS,
  tierDc: (tier) => tierDef(esperGenesisMtg, tier).dc,
  overkillThreshold: (tier) => tierDef(esperGenesisMtg, tier).rootThreshold,
  threatStats: (tier) => ({
    integrity: 1 + tier,
    dc: tierDef(esperGenesisMtg, tier).dc,
    damageDice: Math.max(1, tier),
  }),
  shockgridDice: (tier) => Math.max(1, 2 * tier),
  nodeDc(node, { encounter, session }) {
    if (node.customDc != null) return wardDc(node, session, node.customDc + securityBonus(node, encounter, session));
    const t = tierDef(esperGenesisMtg, node.tier);
    let dc = t.dc;
    if (node.type === 'firewall') dc += getSetting<number>(esperGenesisMtg, encounter, 'firewallBonus');
    if (node.type === 'root') dc += t.rootThreshold;
    return wardDc(node, session, dc + securityBonus(node, encounter, session));
  },
  modifiers: (enc) => esperGenesis.modifiers(enc),
};
