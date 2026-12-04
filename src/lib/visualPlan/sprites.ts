// Top-view plant cutouts from the Enea Adobe libraries ("Trees Plan 1",
// "Perennials & Grasses Plan 1"), stored in public/visual-plan/trees/.

export type SpriteSet = 'tree' | 'accent' | 'existing' | 'shrub';

export const SPRITE_FILES: Record<SpriteSet, string[]> = {
  tree: [
    'tree-acer-sac', 'tree-taxodium', 'tree-acer-sac-2', 'tree-acer-platanoides',
    'tree-tilia-tomentosa', 'tree-platanus', 'tree-liquidambar',
  ],
  accent: [
    'accent-acer-red', 'accent-fagus-purpurea', 'accent-acer-palmatum', 'accent-prunus-white', 'accent-amelanchier',
  ],
  existing: ['existing-betula', 'existing-quercus', 'existing-fagus', 'existing-cupressus', 'existing-juniperus'],
  shrub: [
    'shrub-buxus', 'shrub-hydrangea-white', 'shrub-rhododendron-white', 'shrub-hydrangea-arborescens', 'shrub-sophora',
  ],
};

const cache = new Map<string, Promise<HTMLImageElement | null>>();

const load = (name: string): Promise<HTMLImageElement | null> => {
  if (!cache.has(name)) {
    cache.set(name, new Promise(resolve => {
      const img = new Image();
      img.onload = () => resolve(img.naturalWidth > 0 ? img : null);
      img.onerror = () => resolve(null);
      img.src = `${import.meta.env.BASE_URL ?? '/'}visual-plan/trees/${name}.webp`;
    }));
  }
  return cache.get(name)!;
};

/** Loads all cutouts of a set; missing files are skipped. */
export const loadSprites = async (set: SpriteSet): Promise<HTMLImageElement[]> => {
  const images = await Promise.all(SPRITE_FILES[set].map(load));
  return images.filter((img): img is HTMLImageElement => !!img);
};
