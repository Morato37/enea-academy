/*
  # Invasive species list for Italy

  Adds 'IT' to plants_flat.invasive_countries for the species on the Italian list (species only,
  no cultivars). Exact botanical names, compared without case and extra spaces, including the
  usual synonyms of the listed species:
    Pennisetum villosum (syn. Cenchrus longisetus)
    Andropogon virginicus
    Carpobrotus acinaciformis
    Agave americana
    Cortaderia selloana (syn. Cortaderia argentea, Gynerium argenteum)
    Lupinus polyphyllus

  Warnings appear only for projects whose site is in Italy (projects.location_country = 'IT').
*/

UPDATE plants_flat
SET invasive_countries = array_append(invasive_countries, 'IT')
WHERE NOT ('IT' = ANY(invasive_countries))
  AND lower(regexp_replace(trim(botanical_name), '\s+', ' ', 'g')) IN (
    'pennisetum villosum', 'cenchrus longisetus',
    'andropogon virginicus',
    'carpobrotus acinaciformis',
    'agave americana',
    'cortaderia selloana', 'cortaderia argentea', 'gynerium argenteum',
    'lupinus polyphyllus'
  );
