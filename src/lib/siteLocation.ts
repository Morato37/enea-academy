import type { Project } from './supabase';

/**
 * Site of the current selection or project. It comes from the address searched in the zone map or
 * the plant catalog, or is set on the selections page, and is saved with the project.
 */
export interface SiteLocation {
  label: string;
  /** ISO country code, e.g. CH. */
  countryCode: string;
  lat?: number | null;
  lon?: number | null;
  zone?: string | null;
}

export function locationFromProject(project: Project | null | undefined): SiteLocation | null {
  if (!project?.location_country) return null;
  return {
    label: project.location_label || project.location_country,
    countryCode: project.location_country.toUpperCase(),
    lat: project.location_lat ?? null,
    lon: project.location_lon ?? null,
    zone: project.location_zone ?? null,
  };
}

export function locationToProjectColumns(location: SiteLocation | null) {
  return {
    location_label: location?.label ?? null,
    location_country: location?.countryCode ? location.countryCode.toUpperCase() : null,
    location_lat: location?.lat ?? null,
    location_lon: location?.lon ?? null,
    location_zone: location?.zone ?? null,
  };
}

/** Location of the unsaved current selection, kept per user in the browser until it is saved as a project. */
const draftKey = (userId: string) => `site-location-draft:${userId}`;

export function loadDraftLocation(userId: string | undefined): SiteLocation | null {
  if (!userId) return null;
  try {
    const raw = localStorage.getItem(draftKey(userId));
    const parsed = raw ? (JSON.parse(raw) as SiteLocation) : null;
    return parsed?.countryCode ? parsed : null;
  } catch {
    return null;
  }
}

export function saveDraftLocation(userId: string | undefined, location: SiteLocation | null) {
  if (!userId) return;
  try {
    if (location) localStorage.setItem(draftKey(userId), JSON.stringify(location));
    else localStorage.removeItem(draftKey(userId));
  } catch {
    // storage unavailable: the location then only lasts for this page view
  }
}
