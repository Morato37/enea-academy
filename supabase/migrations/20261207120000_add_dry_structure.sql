/*
  # Add "dry structure" attribute to plants_flat

  Adds `dry_structure`: marks perennials (and grasses) whose dried stems, seed heads or
  foliage stay standing and keep their structure through autumn and winter.

  Used by the "Dry structure" filter on the Plants page, shown when the Perennial
  category is selected. Defaults to false; set per plant in the admin plant editor.
*/

ALTER TABLE plants_flat
  ADD COLUMN IF NOT EXISTS dry_structure boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN plants_flat.dry_structure IS
  'Perennial keeps an attractive dry structure (stems, seed heads) through autumn and winter.';
