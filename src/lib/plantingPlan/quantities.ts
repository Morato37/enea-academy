import { density } from './species';
import type { PlanSpecies, PlantRole } from './types';

/**
 * Share of the bed area per role, from the recommended layer distribution
 * (Structural 10–15 %, Companion 25–40 %, Ground Cover 50 %). Normalised over the roles in the plan.
 */
const AREA_SHARE: Record<Exclude<PlantRole, 'Free Floaters'>, number> = {
  Structural: 0.125,
  Companion: 0.325,
  'Ground Cover': 0.5,
};

/** Free floaters are added on top: about 10 % of the other plants, placed in the gaps. */
const FREE_FLOATER_SHARE = 0.1;

/**
 * Calculated number of plants per species (before user overrides).
 * Each role gets its share of the area, split equally among its species; quantity = area × plants per m².
 */
export function calculatedQuantities(species: PlanSpecies[], areaM2: number): number[] {
  const area = Math.max(areaM2, 0);
  const result = species.map(() => 0);
  const byRole = (role: PlantRole) => species.map((s, i) => ({ s, i })).filter(({ s }) => s.role === role);

  const roles = (Object.keys(AREA_SHARE) as (keyof typeof AREA_SHARE)[]).filter(r => byRole(r).length > 0);
  const total = roles.reduce((sum, r) => sum + AREA_SHARE[r], 0);
  for (const role of roles) {
    const members = byRole(role);
    const speciesArea = (area * AREA_SHARE[role]) / total / members.length;
    for (const { s, i } of members) result[i] = Math.max(1, Math.round(speciesArea * density(s)));
  }

  const floaters = byRole('Free Floaters');
  if (floaters.length) {
    const others = result.reduce((a, b) => a + b, 0);
    // With only free floaters in the plan, they fill the bed like any other role.
    const count = others > 0 ? others * FREE_FLOATER_SHARE : floaters.reduce((sum, { s }) => sum + area * density(s), 0);
    const each = count / floaters.length;
    for (const { i } of floaters) result[i] = Math.max(1, Math.round(each));
  }
  return result;
}

/** Quantity per species, with the user's overrides applied. */
export function quantities(species: PlanSpecies[], areaM2: number): number[] {
  const calc = calculatedQuantities(species, areaM2);
  return species.map((s, i) => (s.quantityOverride != null ? Math.max(0, Math.round(s.quantityOverride)) : calc[i]));
}
