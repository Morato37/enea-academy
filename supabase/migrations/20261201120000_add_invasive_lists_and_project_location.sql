/*
  # Invasive species per country, and a site location per project

  1. plants_flat.invasive_countries (text[], ISO country codes, e.g. {CH})
     Countries in which the species is on the list of invasive plants. The platform warns about these
     plants only when the project site is in one of those countries. Other countries (IT, US, ...) can
     get their own lists later without schema changes.

     Initial Swiss list (species only, no cultivars): exact botanical names, compared without case and
     extra spaces, including the usual synonyms of the listed species:
       Aster novi-belgii (syn. Symphyotrichum novi-belgii)
       Cornus sericea (syn. Cornus stolonifera)
       Cotoneaster horizontalis
       Lupinus polyphyllus
       Nassella tenuissima (syn. Stipa tenuissima)
       Miscanthus sinensis
       Akebia quinata
       Erigeron karvinskianus
       Opuntia humifusa
       Sagittaria latifolia

  2. projects.location_* — site of the project (taken over from the address searched in the zone map
     or the plant catalog, or set on the selections page). location_country is an ISO country code.
*/

ALTER TABLE plants_flat
  ADD COLUMN IF NOT EXISTS invasive_countries text[] NOT NULL DEFAULT '{}';

COMMENT ON COLUMN plants_flat.invasive_countries IS
  'ISO country codes of the countries where the species is listed as invasive (e.g. {CH}).';

UPDATE plants_flat
SET invasive_countries = array_append(invasive_countries, 'CH')
WHERE NOT ('CH' = ANY(invasive_countries))
  AND lower(regexp_replace(trim(botanical_name), '\s+', ' ', 'g')) IN (
    'aster novi-belgii', 'symphyotrichum novi-belgii',
    'cornus sericea', 'cornus stolonifera',
    'cotoneaster horizontalis',
    'lupinus polyphyllus',
    'nassella tenuissima', 'stipa tenuissima',
    'miscanthus sinensis',
    'akebia quinata',
    'erigeron karvinskianus',
    'opuntia humifusa',
    'sagittaria latifolia'
  );

ALTER TABLE projects
  ADD COLUMN IF NOT EXISTS location_label text,
  ADD COLUMN IF NOT EXISTS location_country text,
  ADD COLUMN IF NOT EXISTS location_lat double precision,
  ADD COLUMN IF NOT EXISTS location_lon double precision,
  ADD COLUMN IF NOT EXISTS location_zone text;

COMMENT ON COLUMN projects.location_country IS 'ISO country code of the project site (e.g. CH, IT, US).';
