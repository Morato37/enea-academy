import { FALLBACK_FLOWER_COLOR, flowerColor, greenShade } from './colors';
import { defaultPotSize, estimateDensity } from './sizes';
import type { ExcludedPlant, PlanSpecies, PlantKind, PlantRole } from './types';

const ROLES: PlantRole[] = ['Structural', 'Companion', 'Ground Cover', 'Free Floaters'];

const T = (v: unknown) => v === true || v === 'true' || v === 1 || v === 't';
const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** Only perennials, grasses, ferns, succulents and shrubs are part of the planting plan. */
export function plantKind(row: Record<string, unknown>): PlantKind | null {
  if (T(row.category_grass) || T(row.usage_grasses)) return 'grass';
  if (T(row.category_fern) || T(row.usage_ferns)) return 'fern';
  if (T(row.category_perennial)) return 'perennial';
  if (T(row.category_succulent)) return 'succulent';
  if (T(row.category_shrub)) return 'shrub';
  return null;
}

export const EXCLUDED_REASON = 'Not a perennial, grass, fern, succulent or shrub';

/** Grasses and ferns are drawn in green; the other kinds in their flower colour. */
const isGreen = (kind: PlantKind) => kind === 'grass' || kind === 'fern';

function plantRole(row: Record<string, unknown>): PlantRole {
  const layer = String(row.layer ?? '').trim();
  const match = ROLES.find(r => r.toLowerCase() === layer.toLowerCase());
  if (match) return match;
  if (T(row.category_ground_cover) || T(row.usage_ground_cover)) return 'Ground Cover';
  return 'Companion';
}

/**
 * Turns catalog rows (plants_flat) into plan species. Rows that are not perennials, grasses, ferns,
 * succulents or shrubs are returned as excluded. Duplicates are dropped.
 */
export function buildSpecies(rows: Record<string, unknown>[]): { species: PlanSpecies[]; excluded: ExcludedPlant[] } {
  const species: PlanSpecies[] = [];
  const excluded: ExcludedPlant[] = [];
  const seen = new Set<number>();
  let greens = 0;
  for (const row of rows) {
    const id = Number(row.id);
    if (!Number.isFinite(id) || seen.has(id)) continue;
    seen.add(id);
    const botanicalName = String(row.botanical_name ?? '').trim() || `Plant ${id}`;
    const kind = plantKind(row);
    if (!kind) {
      excluded.push({ plantId: id, botanicalName, reason: EXCLUDED_REASON });
      continue;
    }
    species.push(makeSpecies(row, kind, isGreen(kind) ? greenShade(greens++) : null));
  }
  return { species, excluded };
}

function makeSpecies(row: Record<string, unknown>, kind: PlantKind, green: string | null): PlanSpecies {
  const role = plantRole(row);
  const catalogDensity = num(row.plants_per_m2);
  const estimatedDensity = estimateDensity(kind, role, row.perennial_size as string | null, num(row.height_max_cm));
  const flower = isGreen(kind) ? null : flowerColor(row);
  return {
    plantId: Number(row.id),
    botanicalName: String(row.botanical_name ?? '').trim() || `Plant ${row.id}`,
    commonName: String(row.common_name_en ?? row.common_name_de ?? '').trim(),
    kind,
    role,
    catalogDensity,
    estimatedDensity,
    densityOverride: null,
    potSize: defaultPotSize(kind, role, catalogDensity ?? estimatedDensity),
    quantityOverride: null,
    color: green ?? flower ?? FALLBACK_FLOWER_COLOR,
    colorIsFallback: !isGreen(kind) && !flower,
    invasiveCountries: Array.isArray(row.invasive_countries) ? (row.invasive_countries as string[]) : [],
  };
}

/** Next green for a grass or fern added later, so it differs from the ones already in the plan. */
export function nextGreen(species: PlanSpecies[]): string {
  return greenShade(species.filter(s => isGreen(s.kind)).length);
}

export function addSpecies(existing: PlanSpecies[], row: Record<string, unknown>): PlanSpecies | ExcludedPlant {
  const kind = plantKind(row);
  const botanicalName = String(row.botanical_name ?? '').trim() || `Plant ${row.id}`;
  if (!kind) return { plantId: Number(row.id), botanicalName, reason: EXCLUDED_REASON };
  return makeSpecies(row, kind, isGreen(kind) ? nextGreen(existing) : null);
}

export function density(s: PlanSpecies): number {
  return s.densityOverride ?? s.catalogDensity ?? s.estimatedDensity;
}
