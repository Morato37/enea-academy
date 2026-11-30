/*
  # Add planting density to plants_flat

  Adds `plants_per_m2`: the usual number of plants per square metre for perennials, grasses and ferns
  (e.g. 1 for Stipa gigantea, 7 for a medium perennial, 10–12 for ground covers).

  Used by the Planting Plan tool to calculate quantities and the mature spread of each plant
  (spread ≈ 100 cm / √plants_per_m2). Nullable: the tool estimates a value when it is empty.
*/

ALTER TABLE plants_flat
  ADD COLUMN IF NOT EXISTS plants_per_m2 numeric(4,1)
  CHECK (plants_per_m2 IS NULL OR plants_per_m2 > 0);

COMMENT ON COLUMN plants_flat.plants_per_m2 IS
  'Usual planting density (plants per m²) for perennials, grasses and ferns; used by the Planting Plan tool.';
