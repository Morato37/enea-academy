import type { PlantKind, PlantRole, PotSize } from './types';

/** Diameter of the planting circle per pot size, in cm (from the planting plan brief). */
export const POT_DIAMETER_CM: Record<PotSize, number> = {
  'P0.5': 9,
  P1: 11,
  C2: 17,
  C3: 19,
};

export const POT_SIZES: PotSize[] = ['P0.5', 'P1', 'C2', 'C3'];

/** Grid spacing and the offset between bed edge and planting area, in cm. */
export const GRID_CM = 10;
export const MARGIN_CM = 10;

/** Minimum distance between the centres of two plants, in cm. */
export const MIN_CENTER_DISTANCE_CM = 20;

/** Grasses at least this wide when mature count as large grasses: about one plant per m². */
export const LARGE_GRASS_DIAMETER_CM = 50;
export const LARGE_GRASS_SPACING_CM = 100;

/** Mature diameter of free floaters is not drawn; they only need room for their dot. */
export const FREE_FLOATER_DIAMETER_CM = 25;

/** Bed proportions: the user enters only m², the bed is drawn as a 3:2 rectangle. */
export const BED_ASPECT = 1.5;

/**
 * Mature diameter from planting density. A plant planted at n per m² occupies 1/n m²,
 * which is a square with side 100/√n cm, so this is the mature spread.
 */
export function diameterFromDensity(plantsPerM2: number): number {
  return 100 / Math.sqrt(Math.max(plantsPerM2, 0.1));
}

type SizeClass = 'short' | 'medium' | 'tall';

function sizeClass(perennialSize: string | null | undefined, heightMax: number | null | undefined): SizeClass | null {
  const s = (perennialSize || '').toLowerCase().trim();
  if (s === 'short' || s === 'medium' || s === 'tall') return s;
  if (heightMax == null || !(heightMax > 0)) return null;
  // height_max_cm is entered in metres in the admin form; treat small values as metres.
  const cm = heightMax <= 5 ? heightMax * 100 : heightMax;
  if (cm < 40) return 'short';
  if (cm < 80) return 'medium';
  return 'tall';
}

/** Usual planting densities (plants per m²) used until the catalog has a value. */
const DEFAULT_DENSITY: Record<PlantKind, Record<SizeClass, number>> = {
  perennial: { short: 10, medium: 7, tall: 4 },
  grass: { short: 9, medium: 5, tall: 1 },
  fern: { short: 9, medium: 5, tall: 3 },
  succulent: { short: 9, medium: 5, tall: 3 },
  shrub: { short: 4, medium: 2, tall: 1 },
};

export function estimateDensity(
  kind: PlantKind,
  role: PlantRole,
  perennialSize: string | null | undefined,
  heightMax: number | null | undefined,
): number {
  const size = sizeClass(perennialSize, heightMax);
  if (size) return DEFAULT_DENSITY[kind][size];
  if (role === 'Structural') return kind === 'grass' || kind === 'shrub' ? 1 : 4;
  if (role === 'Ground Cover') return 10;
  if (role === 'Free Floaters') return 9;
  return DEFAULT_DENSITY[kind].medium;
}

/**
 * Default pot size: large shrubs in C3, other shrubs, large grasses and structural plants in C2,
 * small ground covers in P0.5, the rest in P1.
 */
export function defaultPotSize(kind: PlantKind, role: PlantRole, density: number): PotSize {
  if (kind === 'shrub') return density <= 1 ? 'C3' : 'C2';
  if (role === 'Structural' || (kind === 'grass' && density <= 3)) return 'C2';
  if (role === 'Ground Cover' && density >= 12) return 'P0.5';
  return 'P1';
}

/** Bed size from the area: a 3:2 rectangle, rounded to the grid. */
export function bedSize(areaM2: number): { widthCm: number; heightCm: number } {
  const a = Math.max(areaM2, 0.5) * 10000;
  const round = (v: number) => Math.max(GRID_CM * 4, Math.round(v / GRID_CM) * GRID_CM);
  return { widthCm: round(Math.sqrt(a * BED_ASPECT)), heightCm: round(Math.sqrt(a / BED_ASPECT)) };
}
