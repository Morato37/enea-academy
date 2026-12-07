import { supabase } from '../supabase';

/**
 * Cover pictures for the booklet cover, read from the image search (table dropbox_images_index).
 * They are the pictures in the Dropbox folder ".../General/1_COVER IMAGES", the same folder the
 * image search shows as "covers".
 */

export interface CoverImage {
  id: string;
  /** Dropbox path, e.g. "/Test Metadata/General/1_COVER IMAGES/Acer palmatum_01.jpg". */
  path: string;
  /** File name without extension, used as label and for searching. */
  name: string;
  /** Direct link the browser can load. */
  url: string;
}

/** ILIKE pattern for the cover folder; "_" in the name is a wildcard there, which is harmless. */
export const COVER_FOLDER_PATTERN = '%/1_COVER IMAGES/%';
const PAGE_SIZE = 1000;
const IMAGE_EXT = /\.(jpe?g|png|webp)$/i;

type Row = { id: string | number; dropbox_path: string; dropbox_shared_link: string | null };

/** Dropbox shared link as a direct image URL (same rule as the moodboard). */
export function directImageUrl(link: string | null): string | null {
  if (!link || !/^https?:\/\//i.test(link)) return null;
  if (!link.includes('dropbox.com')) return link;
  const url = new URL(link);
  url.searchParams.delete('dl');
  url.searchParams.set('raw', '1');
  return url.toString();
}

function fileName(path: string): string {
  const base = path.split('/').pop() || path;
  return base.replace(/\.[^.]+$/, '');
}

let cache: Promise<CoverImage[]> | null = null;

/** All cover pictures, sorted by name. Loaded once per page visit. */
export function loadCoverImages(): Promise<CoverImage[]> {
  if (!cache) {
    cache = fetchCoverImages().catch(error => {
      cache = null;
      throw error;
    });
  }
  return cache;
}

async function fetchCoverImages(): Promise<CoverImage[]> {
  const rows: Row[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from('dropbox_images_index')
      .select('id, dropbox_path, dropbox_shared_link')
      .ilike('dropbox_path', COVER_FOLDER_PATTERN)
      .order('id')
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    rows.push(...((data || []) as Row[]));
    if (!data || data.length < PAGE_SIZE) break;
  }
  const images: CoverImage[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const url = directImageUrl(row.dropbox_shared_link);
    if (!url || !IMAGE_EXT.test(row.dropbox_path) || seen.has(row.dropbox_path.toLowerCase())) continue;
    seen.add(row.dropbox_path.toLowerCase());
    images.push({ id: String(row.id), path: row.dropbox_path, name: fileName(row.dropbox_path), url });
  }
  return images.sort((a, b) => a.name.localeCompare(b.name, 'de', { sensitivity: 'base' }));
}

/** Case-insensitive search in the file name; "_" and "-" count as spaces. */
export function filterCoverImages(images: CoverImage[], query: string): CoverImage[] {
  const words = query.toLowerCase().replace(/[_-]+/g, ' ').split(/\s+/).filter(Boolean);
  if (!words.length) return images;
  return images.filter(img => {
    const name = img.name.toLowerCase().replace(/[_-]+/g, ' ');
    return words.every(w => name.includes(w));
  });
}
