/** Planting plan: generates a planting scheme (perennials, grasses, ferns, succulents, shrubs) for a rectangular bed. */

export type PlantRole = 'Structural' | 'Companion' | 'Ground Cover' | 'Free Floaters';
export type PlantKind = 'perennial' | 'grass' | 'fern' | 'succulent' | 'shrub';
export type PotSize = 'P0.5' | 'P1' | 'C2' | 'C3';

/** One species in the plan, as edited by the user. */
export interface PlanSpecies {
  plantId: number;
  botanicalName: string;
  commonName: string;
  kind: PlantKind;
  role: PlantRole;
  /** Plants per m² from the catalog (null when not maintained yet). */
  catalogDensity: number | null;
  /** Estimated plants per m² when the catalog has no value. */
  estimatedDensity: number;
  /** User override of plants per m². */
  densityOverride: number | null;
  potSize: PotSize;
  /** User override of the calculated quantity. */
  quantityOverride: number | null;
  /** Circle colour: flower colour for perennials, succulents and shrubs, a shade of green for grasses and ferns. */
  color: string;
  /** True when a flowering plant has no flower colour in the catalog (colour is a fallback). */
  colorIsFallback: boolean;
  /** ISO codes of the countries where the species is listed as invasive (plants_flat.invasive_countries). */
  invasiveCountries?: string[];
}

/** A plant that was imported but is not part of the planting plan. */
export interface ExcludedPlant {
  plantId: number;
  botanicalName: string;
  reason: string;
}

export interface Bed {
  /** Area as entered by the user, in m². */
  areaM2: number;
  /** Outer size in cm (rounded to the grid). */
  widthCm: number;
  heightCm: number;
  /** Distance from the bed edge to the planting area, in cm. */
  marginCm: number;
  /** Grid spacing in cm. */
  gridCm: number;
}

/** One plant placed in the bed. Coordinates in cm from the top-left corner of the bed. */
export interface PlacedPlant {
  speciesIndex: number;
  x: number;
  y: number;
  /** Group (drift) of plants of the same species placed together; -1 for plants spread on their own. */
  group: number;
}

/** Two plants that sit closer together than the spacing rules allow. */
export interface SpacingConflict {
  a: number;
  b: number;
}

export interface PlantingLayout {
  bed: Bed;
  plants: PlacedPlant[];
  conflicts: SpacingConflict[];
}
