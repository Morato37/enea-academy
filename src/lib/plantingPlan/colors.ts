/** Circle colours for the planting plan. */

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** Used when a perennial has no flower colour in the catalog. */
export const FALLBACK_FLOWER_COLOR = '#b9a7c9';

/**
 * Greens for grasses and ferns, spread over hue (yellow-green to blue-green) and lightness,
 * ordered so that consecutive entries differ clearly.
 */
const GREENS = [
  '#6aa84f', '#1e5631', '#b5cf3a', '#2f8f83', '#8fd18a', '#4b6b1f',
  '#3c9d5d', '#c9e4a5', '#0f4d4a', '#99a83a', '#5fbfa0', '#2d3f12',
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

// ── Keeping species apart ─────────────────────────────────────────────

function hexToRgb(hex: string): [number, number, number] {
  return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
}

function rgbToHex(r: number, g: number, b: number): string {
  const c = (v: number) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}

/** CIE L*a*b* (D65), used to measure how different two colours look. */
function toLab(hex: string): [number, number, number] {
  const lin = (v: number) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const [r, g, b] = hexToRgb(hex).map(lin);
  const x = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047;
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883;
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
}

function difference(a: string, b: string): number {
  const [l1, a1, b1] = toLab(a);
  const [l2, a2, b2] = toLab(b);
  return Math.hypot(l1 - l2, a1 - a2, b1 - b2);
}

function hslToHex(h: number, s: number, l: number): string {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return rgbToHex(f(0) * 255, f(8) * 255, f(4) * 255);
}

/** Colours that look clearly different (Lab distance) are kept; closer ones are adjusted. */
const MIN_DIFFERENCE = 22;

/**
 * Display colours for the species of a plan. Each species keeps its own colour when it is clearly
 * different from the ones before it; otherwise it gets the nearest variant (lighter, darker or a small
 * hue shift) that stands apart, so a pink stays pink and a green stays green.
 */
export function distinctColors(colors: string[]): string[] {
  const out: string[] = [];
  for (const base of colors) {
    const hex = normalizeHex(base) ?? FALLBACK_FLOWER_COLOR;
    const nearest = (c: string) => out.reduce((m, o) => Math.min(m, difference(c, o)), Infinity);
    if (nearest(hex) >= MIN_DIFFERENCE) {
      out.push(hex);
      continue;
    }
    const { h, s, l } = hsl(hex);
    let best = hex;
    let bestScore = -Infinity;
    for (const dl of [0, -0.12, 0.12, -0.22, 0.2, -0.3]) {
      for (const dh of [0, -18, 18, -35, 35]) {
        const cl = Math.min(0.85, Math.max(0.18, l + dl));
        const cs = Math.min(1, Math.max(0.25, s));
        const c = hslToHex((h + dh + 360) % 360, cs, cl);
        // Prefer enough distance with as little change as possible.
        const room = Math.min(nearest(c), MIN_DIFFERENCE * 1.5);
        const score = room - difference(c, hex) * 0.25;
        if (score > bestScore) {
          bestScore = score;
          best = c;
        }
      }
    }
    out.push(best);
  }
  return out;
}

/** Black or white text, whichever reads better on the given colour. */
export function textColorOn(hex: string): string {
  const [r, g, b] = hexToRgb(normalizeHex(hex) ?? '#888888');
  return 0.299 * r + 0.587 * g + 0.114 * b > 160 ? '#111827' : '#ffffff';
}
