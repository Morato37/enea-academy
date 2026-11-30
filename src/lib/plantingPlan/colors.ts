/** Circle colours for the planting plan. */

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** Used when a perennial has no flower colour in the catalog. */
export const FALLBACK_FLOWER_COLOR = '#b9a7c9';

/** Distinct greens for grasses and ferns, light to dark, alternating so neighbours in the list differ. */
const GREENS = [
  '#7fb069', '#3f7d4e', '#a8c686', '#5a9367', '#c5d86d', '#2e5e3e',
  '#8fbf9f', '#4f772d', '#b5d99c', '#6a994e', '#90a955', '#386641',
];

function normalizeHex(value: unknown): string | null {
  const s = String(value ?? '').trim();
  if (!/^#?[0-9a-f]{6}$/i.test(s)) return null;
  return (s.startsWith('#') ? s : `#${s}`).toLowerCase();
}

function hsl(hex: string): { h: number; s: number; l: number } {
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  let h: number;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return { h: (h * 60 + 360) % 360, s, l };
}

/** Leaf green: a green hue that is neither nearly grey nor nearly white. */
function isLeafGreen(hex: string): boolean {
  const { h, s, l } = hsl(hex);
  return h >= 65 && h <= 170 && s >= 0.12 && l <= 0.85;
}

function isWhite(hex: string): boolean {
  const { s, l } = hsl(hex);
  return l >= 0.88 || (l >= 0.8 && s <= 0.3);
}

/**
 * Flower colour of a perennial from the monthly catalog colours (color_* and color2_*).
 * Leaf greens are ignored. When a plant flowers white and in another colour, the other colour wins;
 * otherwise the colour that covers the most months is used.
 */
export function flowerColor(row: Record<string, unknown>): string | null {
  const counts = new Map<string, number>();
  for (const m of MONTHS) {
    for (const key of [`color_${m}`, `color2_${m}`]) {
      const hex = normalizeHex(row[key]);
      if (!hex || isLeafGreen(hex)) continue;
      counts.set(hex, (counts.get(hex) || 0) + 1);
    }
  }
  const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([hex]) => hex);
  return ranked.find(hex => !isWhite(hex)) ?? ranked[0] ?? null;
}

/** The n-th green shade; each grass or fern species gets its own. */
export function greenShade(index: number): string {
  return GREENS[index % GREENS.length];
}
