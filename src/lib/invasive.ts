/**
 * Invasive species per country.
 *
 * plants_flat.invasive_countries holds the ISO codes of the countries whose list of invasive plants
 * contains the species (currently the Swiss and Italian lists). Warnings are shown only when the project
 * site is in such a country: a plant that is invasive in Switzerland is not flagged for a project
 * in Italy (which has its own list) or the USA.
 */

/** Countries that have a list in the platform, with the label used in badges and exports. */
export const INVASIVE_LISTS: { code: string; name: string; labelDe: string }[] = [
  { code: 'CH', name: 'Switzerland', labelDe: 'Invasiv in der Schweiz' },
  { code: 'IT', name: 'Italy', labelDe: 'Invasiv in Italien' },
];

export function countryName(code: string | null | undefined): string {
  const c = (code || '').toUpperCase();
  return INVASIVE_LISTS.find(l => l.code === c)?.name ?? c;
}

/** True when the plant is on the invasive list of the given country. */
export function isInvasiveIn(
  plant: { invasive_countries?: string[] | null } | null | undefined,
  country: string | null | undefined,
): boolean {
  if (!plant || !country) return false;
  const c = country.toUpperCase();
  return (plant.invasive_countries || []).some(x => (x || '').toUpperCase() === c);
}

/** "Invasive in Switzerland" (English) or "Invasiv in der Schweiz" (German). */
export function invasiveLabel(country: string, language: 'de' | 'en' = 'en'): string {
  const c = country.toUpperCase();
  if (language === 'de') return INVASIVE_LISTS.find(l => l.code === c)?.labelDe ?? `Invasiv (${c})`;
  return `Invasive in ${countryName(c)}`;
}
