// Seamless texture tiles for the visual plan.
//
// Each material first looks for a real texture image in
//   public/visual-plan/textures/<material>.jpg  (or .png)
// so the Enea texture library can simply be dropped in there. If no image is
// found, a procedural placeholder tile is generated.

import { MATERIAL_BY_KEY, type MaterialKey } from './materials';

type Ctx = CanvasRenderingContext2D;

/** Deterministic random numbers so every run looks the same. */
const rng = (seed: number) => () => {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const pick = <T,>(r: () => number, arr: T[]): T => arr[Math.floor(r() * arr.length)];

/** Draws a shape at (x,y) and its wrapped copies so the tile is seamless. */
const wrapped = (size: number, x: number, y: number, reach: number, draw: (x: number, y: number) => void) => {
  for (const dx of [-size, 0, size]) {
    for (const dy of [-size, 0, size]) {
      const px = x + dx;
      const py = y + dy;
      if (px + reach < 0 || py + reach < 0 || px - reach > size || py - reach > size) continue;
      draw(px, py);
    }
  }
};

const dot = (ctx: Ctx, size: number, x: number, y: number, r: number, color: string, alpha = 1) => {
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  wrapped(size, x, y, r, (px, py) => {
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.globalAlpha = 1;
};

const stroke = (ctx: Ctx, size: number, x: number, y: number, len: number, angle: number, width: number, color: string, alpha = 1) => {
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  const dx = Math.cos(angle) * len;
  const dy = Math.sin(angle) * len;
  wrapped(size, x, y, len, (px, py) => {
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(px + dx, py + dy);
    ctx.stroke();
  });
  ctx.globalAlpha = 1;
};

const grassStrokes = (ctx: Ctx, size: number, u: number, r: () => number, density: number, colors: string[], alpha: number) => {
  const n = Math.round(density * (size / u) ** 2);
  for (let i = 0; i < n; i++) {
    stroke(ctx, size, r() * size, r() * size, (1 + r() * 2.5) * u, r() * Math.PI * 2, 0.6 * u, pick(r, colors), alpha);
  }
};

const foliage = (ctx: Ctx, size: number, u: number, r: () => number, count: number, rMin: number, rMax: number, colors: string[], alpha: number) => {
  const n = Math.round(count * (size / u / 256) ** 2);
  for (let i = 0; i < n; i++) {
    dot(ctx, size, r() * size, r() * size, (rMin + r() * (rMax - rMin)) * u, pick(r, colors), alpha);
  }
};

type Painter = (ctx: Ctx, size: number, u: number, r: () => number) => void;

const treeFoliage: Painter = (ctx, s, u, r) => {
  ctx.fillStyle = '#55833a';
  ctx.fillRect(0, 0, s, s);
  foliage(ctx, s, u, r, 700, 2.5, 6, ['#4f7b34', '#6b9a48', '#3f6a2a', '#5f8f3f'], 0.8);
  foliage(ctx, s, u, r, 900, 1, 2.5, ['#7fae58', '#8dbb63', '#9cc670'], 0.55);
};

type PaintedKey = 'lawn' | 'water' | 'meadow' | 'reeds' | 'perennials' | 'paving' | 'slabs' | 'wood' | 'stones' | 'hedge'
  | 'building' | 'trees' | 'treesExisting' | 'shrubs';

const PAINTERS: Record<PaintedKey, Painter> = {
  lawn: (ctx, s, u, r) => {
    ctx.fillStyle = '#84b058';
    ctx.fillRect(0, 0, s, s);
    grassStrokes(ctx, s, u, r, 0.35, ['#78a64e', '#8fbb62', '#6f9e47', '#97c26b', '#80ad55'], 0.55);
  },
  meadow: (ctx, s, u, r) => {
    ctx.fillStyle = '#86b656';
    ctx.fillRect(0, 0, s, s);
    grassStrokes(ctx, s, u, r, 0.45, ['#79a94c', '#9cc56f', '#6c9a45', '#a9cd80'], 0.6);
    const n = Math.round(0.012 * (s / u) ** 2);
    for (let i = 0; i < n; i++) {
      const c = r();
      const color = c < 0.6 ? '#ffffff' : c < 0.85 ? '#f3e27a' : '#b9aee6';
      dot(ctx, s, r() * s, r() * s, (0.5 + r() * 0.8) * u, color, 0.9);
    }
  },
  reeds: (ctx, s, u, r) => {
    ctx.fillStyle = '#93a463';
    ctx.fillRect(0, 0, s, s);
    const n = Math.round(0.25 * (s / u) ** 2);
    for (let i = 0; i < n; i++) {
      stroke(ctx, s, r() * s, r() * s, (4 + r() * 6) * u, -Math.PI / 2 + (r() - 0.5) * 0.8, 0.6 * u, pick(r, ['#b7bf86', '#7f8f55', '#a7b277']), 0.7);
    }
  },
  perennials: (ctx, s, u, r) => {
    ctx.fillStyle = '#668e49';
    ctx.fillRect(0, 0, s, s);
    foliage(ctx, s, u, r, 900, 2, 5, ['#5f8a42', '#7ea65a', '#8db36a', '#4f7a3a', '#9cbf78'], 0.85);
    // Flower clusters – white, lavender and blue (no pink tones).
    const clusters = Math.round(0.004 * (s / u) ** 2);
    for (let i = 0; i < clusters; i++) {
      const cx = r() * s;
      const cy = r() * s;
      const color = pick(r, ['#ffffff', '#ffffff', '#c9bdf0', '#8a9be0', '#f1ecd2']);
      const k = 4 + Math.floor(r() * 8);
      for (let j = 0; j < k; j++) {
        dot(ctx, s, cx + (r() - 0.5) * 6 * u, cy + (r() - 0.5) * 6 * u, (0.6 + r() * 0.9) * u, color, 0.9);
      }
    }
  },
  hedge: (ctx, s, u, r) => {
    ctx.fillStyle = '#3c6a2c';
    ctx.fillRect(0, 0, s, s);
    foliage(ctx, s, u, r, 2200, 1, 2.6, ['#4b7a36', '#355d27', '#5a8a40', '#2f5422'], 0.85);
    foliage(ctx, s, u, r, 500, 0.5, 1.2, ['#7aa556', '#86b061'], 0.5);
  },
  trees: (ctx, s, u, r) => treeFoliage(ctx, s, u, r),
  treesExisting: (ctx, s, u, r) => treeFoliage(ctx, s, u, r),
  shrubs: (ctx, s, u, r) => treeFoliage(ctx, s, u, r),
  paving: (ctx, s, u, r) => {
    ctx.fillStyle = '#8f8d87';
    ctx.fillRect(0, 0, s, s);
    const cell = 4.5 * u;
    const n = Math.max(1, Math.round(s / cell));
    const c = s / n;
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        ctx.fillStyle = pick(r, ['#b3b1ab', '#9f9d97', '#aaa8a1', '#bdbbb4', '#a6a49d']);
        const j = (r() - 0.5) * 0.25 * c;
        ctx.beginPath();
        ctx.roundRect(x * c + c * 0.08 + j, y * c + c * 0.08 + j, c * 0.84, c * 0.84, c * 0.25);
        ctx.fill();
      }
    }
  },
  slabs: (ctx, s, u, r) => {
    ctx.fillStyle = '#c4c2bc';
    ctx.fillRect(0, 0, s, s);
    const rows = Math.max(1, Math.round(s / (12 * u)));
    const h = s / rows;
    const perRow = Math.max(1, Math.round(s / (24 * u)));
    const w = s / perRow;
    for (let y = 0; y < rows; y++) {
      const off = y % 2 ? w / 2 : 0;
      for (let x = -1; x < perRow; x++) {
        const shade = 214 + Math.floor(r() * 14);
        ctx.fillStyle = `rgb(${shade},${shade - 2},${shade - 6})`;
        ctx.fillRect(x * w + off + 0.4 * u, y * h + 0.4 * u, w - 0.8 * u, h - 0.8 * u);
      }
    }
  },
  wood: (ctx, s, u, r) => {
    ctx.fillStyle = '#8f6b48';
    ctx.fillRect(0, 0, s, s);
    const rows = Math.max(1, Math.round(s / (6 * u)));
    const h = s / rows;
    for (let y = 0; y < rows; y++) {
      ctx.fillStyle = pick(r, ['#b08a62', '#a98259', '#b8936b']);
      ctx.fillRect(0, y * h + 0.3 * u, s, h - 0.6 * u);
      for (let k = 0; k < 4; k++) {
        stroke(ctx, s, r() * s, y * h + r() * h, (10 + r() * 20) * u, 0, 0.3 * u, '#9a7550', 0.5);
      }
    }
  },
  stones: (ctx, s, u, r) => {
    ctx.fillStyle = '#ebe9e3';
    ctx.fillRect(0, 0, s, s);
    foliage(ctx, s, u, r, 1500, 0.3, 0.8, ['#dedbd3', '#f5f3ee', '#d6d3cb'], 0.6);
  },
  water: (ctx, s, u, r) => {
    ctx.fillStyle = '#bcd5e2';
    ctx.fillRect(0, 0, s, s);
    const n = Math.round(0.02 * (s / u) ** 2);
    for (let i = 0; i < n; i++) {
      stroke(ctx, s, r() * s, r() * s, (6 + r() * 14) * u, (r() - 0.5) * 0.15, 0.6 * u, pick(r, ['#d4e5ee', '#a9c8d8']), 0.45);
    }
  },
  building: (ctx, s) => {
    ctx.fillStyle = '#f7f7f4';
    ctx.fillRect(0, 0, s, s);
  },
};

/** Placeholder painter: the material's own, else its fallback's, else perennials. */
const painterFor = (key: MaterialKey): Painter => {
  const own = PAINTERS[key as PaintedKey];
  if (own) return own;
  const fallback = MATERIAL_BY_KEY.get(key)?.fallback;
  return (fallback && PAINTERS[fallback as PaintedKey]) || PAINTERS.perennials;
};

const imageCache = new Map<string, Promise<HTMLImageElement | null>>();

const loadImage = (src: string): Promise<HTMLImageElement | null> =>
  new Promise(resolve => {
    const img = new Image();
    img.onload = () => resolve(img.naturalWidth > 0 ? img : null);
    img.onerror = () => resolve(null);
    img.src = src;
  });

/** Looks for a user supplied texture in public/visual-plan/textures/. */
export const loadCustomTexture = (key: MaterialKey): Promise<HTMLImageElement | null> => {
  if (!imageCache.has(key)) {
    const base = `${import.meta.env.BASE_URL ?? '/'}visual-plan/textures/${key}`;
    imageCache.set(key, loadImage(`${base}.jpg`).then(img => img ?? loadImage(`${base}.png`)));
  }
  return imageCache.get(key)!;
};

/**
 * Real-world size (metres) one tile of an Enea texture covers (`tileM` in
 * materials.ts). Kept a bit larger than nature where the detail would
 * otherwise vanish on the plan.
 */
const tileMeters = (key: MaterialKey): number => MATERIAL_BY_KEY.get(key)?.tileM ?? 4;
const MIN_TILE_PX = 48;

/** Scales an image to an exact tile size, halving step by step for quality. */
const resampleTile = (img: HTMLImageElement, width: number, height: number): HTMLCanvasElement => {
  let src: CanvasImageSource = img;
  let w = img.naturalWidth;
  let h = img.naturalHeight;
  while (w / 2 > width && h / 2 > height) {
    const c = document.createElement('canvas');
    c.width = Math.round(w / 2);
    c.height = Math.round(h / 2);
    const cx = c.getContext('2d')!;
    cx.imageSmoothingQuality = 'high';
    cx.drawImage(src, 0, 0, c.width, c.height);
    src = c;
    w = c.width;
    h = c.height;
  }
  const out = document.createElement('canvas');
  out.width = width;
  out.height = height;
  const ox = out.getContext('2d')!;
  ox.imageSmoothingQuality = 'high';
  ox.drawImage(src, 0, 0, width, height);
  return out;
};

/**
 * Returns a repeatable tile for the material.
 * `unit` = pixels per texture unit; it scales the procedural detail with the
 * render resolution so textures keep their real-world size.
 * `pxPerMeter` sizes the real Enea textures to the plan scale.
 */
export const createTextureTile = async (
  key: Exclude<MaterialKey, 'lines'>,
  unit: number,
  pxPerMeter: number,
): Promise<{ tile: CanvasImageSource; scale: number; custom: boolean }> => {
  const custom = await loadCustomTexture(key);
  if (custom) {
    // Width = real-world size; height keeps the image's aspect ratio
    // (stretcher-bond textures are not square).
    const aspect = custom.naturalHeight / Math.max(1, custom.naturalWidth);
    const width = Math.max(MIN_TILE_PX, Math.round(tileMeters(key) * pxPerMeter));
    const height = Math.max(1, Math.round(width * aspect));
    return { tile: resampleTile(custom, width, height), scale: 1, custom: true };
  }
  const size = Math.max(96, Math.round(256 * unit));
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  painterFor(key)(ctx, size, unit, rng(key.length * 7919 + key.charCodeAt(0)));
  return { tile: c, scale: 1, custom: false };
};
