// Visual plan generator (prototype).
//
// Takes a CAD plan exported to PDF with its layers (optional content groups),
// renders each group of layers on its own, turns the linework/hatches into
// area masks and paints every area with the matching Enea texture.

import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist/types/src/display/api';
import {
  Mask, boxBlur, bounds, close, componentAt, createMask, dilate, fillHoles, fillOutlines, isEmpty, labelComponents, maskFromImageData,
  maskToCanvas, resampleMask, subtract, union,
} from './masks';
import {
  LayerAssignment, LayerMode, MATERIALS, MaterialDef, MaterialKey, materialsIn, resolveAssignment, shortLayerName,
} from './materials';
import { createTextureTile } from './textures';
import { Crown, findCrowns } from './crowns';
import { SpriteSet, loadSprites } from './sprites';

export interface PlanLayer {
  id: string;
  name: string;
  shortName: string;
  /** Share of the page covered by the layer's drawing (0..1). */
  coverage: number;
  /** Looks like a sheet frame (spans the whole page) – never textured. */
  isFrame: boolean;
  assignment: LayerAssignment;
}

export type Rotation = 0 | 90 | 180 | 270;
export type GroundMode = 'auto' | 'lawn' | 'neutral';

/** Colour of the ground outside the designed areas (neutral mode). */
const NEUTRAL_GROUND = '#e6e4da';

export interface GenerateOptions {
  /** Pixels per PDF point for finding the areas. 0.6 ≈ 2000 px on the long side of an A0 sheet. */
  scale: number;
  /**
   * Pixels per PDF point of the finished image (default: scale). Areas are
   * found at `scale` and painted at this resolution, with the plan's lines
   * drawn straight from the PDF – sharp when zoomed in or printed.
   */
  outputScale?: number;
  /** Upper limit for the finished image in pixels; the output scale is lowered to fit. */
  maxPixels?: number;
  rotation: Rotation;
  /** Plan scale denominator (200 for 1:200). */
  planScale: number;
  /** Mix red / flowering accent trees in among the new trees. */
  accents: boolean;
  /**
   * What the undrawn ground shows. 'auto': lawn, unless the plan draws its
   * lawn areas itself – then the rest is neutral surroundings.
   */
  ground?: GroundMode;
  /** Areas the user re-assigned by clicking on them, applied in order. */
  zoneEdits?: ZoneEdit[];
  onProgress?: (message: string, fraction: number) => void;
}

/**
 * The user changed the material of one area: the area at PDF point (x, y)
 * becomes `to` ('none' = undrawn ground). Areas are those the plan itself
 * yields (before any edit), so an area keeps its outline even when it gets
 * the same material as its neighbour. `from` is what it showed before.
 * PDF coordinates keep the edit valid for every resolution and rotation.
 */
export interface ZoneEdit {
  x: number;
  y: number;
  from: MaterialKey | 'none';
  to: MaterialKey | 'none';
}

/** A clickable area of the finished plan. */
export interface PlanZone {
  /** Material painted there, or 'none' for the undrawn ground. */
  material: MaterialKey | 'none';
  /** False where the plan draws no area (plain ground): nothing to change. */
  editable: boolean;
  /** PDF point of the click, for a ZoneEdit. */
  x: number;
  y: number;
  /** The whole area over the finished image, for highlighting (lower resolution, stretch it to the image). */
  highlight: HTMLCanvasElement | null;
}

export interface VisualPlanResult {
  canvas: HTMLCanvasElement;
  /** Materials that ended up in the image (for the legend). */
  materials: MaterialKey[];
  /** Area under a pixel of the finished image (null outside the image). */
  zoneAt: (x: number, y: number) => PlanZone | null;
  /** PDF point (as in PlanZone) → pixel of the finished image. */
  toCanvas: (x: number, y: number) => [number, number];
  /** Direction of north in the image, degrees clockwise from up (assumes north is up on the sheet). */
  northAngle: number;
  /** The garden (sharp part) in image pixels, or null when nothing is designed. */
  siteBox: { x: number; y: number; w: number; h: number } | null;
}

// ── Area edits, remembered per plan in this browser ─────────────────────────
const ZONE_STORAGE_KEY = 'enea.visualPlan.zoneEdits.v1';

export const loadZoneEdits = (planKey: string): ZoneEdit[] => {
  try {
    const all = JSON.parse(localStorage.getItem(ZONE_STORAGE_KEY) ?? '{}');
    return Array.isArray(all[planKey]) ? all[planKey] : [];
  } catch {
    return [];
  }
};

export const saveZoneEdits = (planKey: string, edits: ZoneEdit[]): void => {
  try {
    const all = JSON.parse(localStorage.getItem(ZONE_STORAGE_KEY) ?? '{}');
    if (edits.length > 0) all[planKey] = edits;
    else delete all[planKey];
    localStorage.setItem(ZONE_STORAGE_KEY, JSON.stringify(all));
  } catch {
    /* storage unavailable – edits just aren't remembered */
  }
};

/** Materials whose areas can be re-assigned by clicking (not trees or lines). */
export const EDITABLE_MATERIALS: MaterialKey[] = MATERIALS
  .filter(m => m.defaultMode !== 'objects' && m.key !== 'lines')
  .map(m => m.key);

const INK_THRESHOLD = 12;
const HATCH_CLOSE_PT = 8; // gap between hatch strokes that is bridged
const HATCH_HOLE_PT = 24; // leftover holes in hatches up to this size are filled
const HATCH_SPARSE_PT = 18; // gap bridged for sparse dot / cross hatches
const STONE_MAX_PT = 22; // outlines up to this size count as stepping stones
const CROWN_CLOSE_PT = 2; // gaps in crown outlines (dashed circles) that are bridged
const CROWN_MIN_M = 0.3; // smallest crown radius in metres
const PATH_MAX_M = 6; // widest path (metres) that is recognised from its two edge lines alone
const DOOR_MAX_M = 1.6; // widest wall opening (door, gate) that is closed to fill a building
/** Architect's linework layers that are both building area and wall lines. */
const ARCHITECTURE_LINES = /^\d{3}\.\d{1,3}_A_ARC_Architecture$/i;
const PATH_MATERIALS = new Set<MaterialKey>(['paving', 'slabs', 'pavers', 'wood']);
const SHADOW_DIR: [number, number] = [-0.55, -0.83];
const LINE_WIDTH_M = 0.06; // drawn width of the plan's lines // cast shadows fall up and to the left
const HAZE_FALLOFF_M = 5; // width of the fade from the garden into the surroundings
const HAZE_BLUR_M = 3; // the surroundings are this much out of focus…
const HAZE_COLOR = '#7d9b6c'; // …and veiled in this misty green
const HAZE_ALPHA = 0.55;
const ACCENT_SHARE = 0.12; // share of new trees drawn as red / flowering accents
const HATCH_SCALE_RATIO = 1.6; // fine vs. coarse hatch: ink densities at least this far apart
const HATCH_SCALE_VALLEY = 0.15; // the density histogram must dip this low between the two
const HATCH_SCALE_WINDOW_M = 0.6; // window (metres) in which the hatch density is measured
const HATCH_SCALE_PX_PER_M = 17; // resolution the hatch sizes are compared at
const HATCH_SCALE_MAX_RENDER = 1.2; // …but never render larger than this for it
const HATCH_SCALE_MIN_M2 = 6; // smallest area (m²) that is split off as the other pattern
/** Hatch drawn in two sizes on one layer: the coarse part is another material. */
const COARSE_HATCH: Partial<Record<MaterialKey, MaterialKey>> = { pavers: 'slabs' };
const PT_PER_M_AT_1 = 72 / 0.0254; // PDF points per metre at scale 1:1

const yieldToBrowser = () => new Promise(resolve => setTimeout(resolve, 0));

/** Reads the plan scale (e.g. "1:200") from the title block text. */
export const detectPlanScale = async (doc: PDFDocumentProxy): Promise<number | null> => {
  try {
    const page = await doc.getPage(1);
    const text = await page.getTextContent();
    const counts = new Map<number, number>();
    for (const item of text.items) {
      const str = 'str' in item ? item.str : '';
      for (const m of str.matchAll(/(?:^|[^\d.])1\s*:\s*(\d{2,4})(?!\d)/g)) {
        const v = Number(m[1]);
        if (v >= 20 && v <= 2500) counts.set(v, (counts.get(v) ?? 0) + 1);
      }
    }
    let best: number | null = null;
    for (const [v, n] of counts) if (best === null || n > counts.get(best)!) best = v;
    return best;
  } catch {
    return null;
  }
};

const SPRITE_SET: Partial<Record<MaterialKey, SpriteSet>> = {
  trees: 'tree',
  treesExisting: 'existing',
  shrubs: 'shrub',
};

/** Small deterministic hash so a tree keeps its look between renders. */
const hash = (a: number, b: number) => {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/**
 * Removes legend samples from the content mask. A legend is a row or column of
 * three or more identical small boxes (the material swatches); everything small
 * around them along that row/column (symbol samples) goes too.
 */
const removeLegend = (content: Mask): Mask => {
  const { width: w, height: h } = content;
  const { labels, sizes } = labelComponents(content);
  const n = sizes.length;
  const bx0 = new Int32Array(n).fill(w);
  const by0 = new Int32Array(n).fill(h);
  const bx1 = new Int32Array(n).fill(-1);
  const by1 = new Int32Array(n).fill(-1);
  for (let p = 0; p < labels.length; p++) {
    const l = labels[p];
    if (!l) continue;
    const x = p % w;
    const y = (p - x) / w;
    if (x < bx0[l]) bx0[l] = x;
    if (x > bx1[l]) bx1[l] = x;
    if (y < by0[l]) by0[l] = y;
    if (y > by1[l]) by1[l] = y;
  }
  const side = Math.max(w, h);
  const maxSide = side * 0.04;
  const minSide = Math.max(3, side * 0.002);
  const tol = Math.max(2, side * 0.0015);
  const boxes: { x0: number; y0: number; x1: number; y1: number; bw: number; bh: number }[] = [];
  for (let l = 1; l < n; l++) {
    const bw = bx1[l] - bx0[l] + 1;
    const bh = by1[l] - by0[l] + 1;
    if (bw > maxSide || bh > maxSide || bw < minSide || bh < minSide) continue;
    if (sizes[l] < 0.8 * bw * bh) continue; // not a filled box
    boxes.push({ x0: bx0[l], y0: by0[l], x1: bx1[l], y1: by1[l], bw, bh });
  }

  // Small components (candidates for legend symbols).
  const small: number[] = [];
  for (let l = 1; l < n; l++) {
    if (bx1[l] - bx0[l] <= maxSide && by1[l] - by0[l] <= maxSide) small.push(l);
  }

  const drop = new Uint8Array(n);
  let found = false;
  for (const vertical of [true, false]) {
    const lo0 = vertical ? by0 : bx0; // along the legend
    const lo1 = vertical ? by1 : bx1;
    const ac0 = vertical ? bx0 : by0; // across the legend
    const ac1 = vertical ? bx1 : by1;
    for (const a of boxes) {
      const group = boxes.filter(b => Math.abs(b.bw - a.bw) <= tol && Math.abs(b.bh - a.bh) <= tol
        && (vertical ? Math.abs(b.x0 - a.x0) <= tol : Math.abs(b.y0 - a.y0) <= tol));
      if (group.length < 3) continue;
      // The swatches of a legend sit close together, at a regular spacing.
      const along = group.map(b => (vertical ? b.y0 : b.x0)).sort((p, q) => p - q);
      const size = vertical ? a.bh : a.bw;
      const gaps: number[] = [];
      for (let i = 1; i < along.length; i++) if (along[i] - along[i - 1] <= size * 5) gaps.push(along[i] - along[i - 1]);
      if (gaps.length < 2) continue;
      gaps.sort((p, q) => p - q);
      const spacing = gaps[gaps.length >> 1];
      found = true;

      // Grow along the legend: every small component in the same band whose
      // start is within three swatch spacings of the legend so far.
      const band0 = (vertical ? a.x0 : a.y0) - Math.max(a.bw, a.bh);
      const band1 = (vertical ? a.x1 : a.y1) + Math.max(a.bw, a.bh);
      const inBand = small
        .filter(l => (ac0[l] + ac1[l]) / 2 >= band0 && (ac0[l] + ac1[l]) / 2 <= band1)
        .sort((p, q) => lo0[p] - lo0[q]);
      let start = along[0];
      let stop = along[along.length - 1] + size;
      let grew = true;
      while (grew) {
        grew = false;
        for (const l of inBand) {
          if (drop[l]) continue;
          if (lo0[l] <= stop + 3 * spacing && lo1[l] >= start - 3 * spacing) {
            drop[l] = 1;
            start = Math.min(start, lo0[l]);
            stop = Math.max(stop, lo1[l]);
            grew = true;
          }
        }
      }
    }
  }
  if (!found) return content;

  const out = createMask(w, h);
  for (let p = 0; p < labels.length; p++) if (labels[p] && !drop[labels[p]]) out.data[p] = 255;
  return out;
};

/**
 * Bounds of the plan itself, without small isolated clusters far away from it
 * (legend swatches, symbol samples in the margin).
 */
const mainDrawingBounds = (content: Mask) => {
  const { width: w, height: h } = content;
  const grown = dilate(content, Math.max(w, h) * 0.015);
  const { labels, sizes } = labelComponents(grown);
  if (sizes.length <= 1) return null;
  const ink = new Float64Array(sizes.length);
  for (let p = 0; p < labels.length; p++) if (content.data[p]) ink[labels[p]]++;
  let largest = 0;
  for (let l = 1; l < ink.length; l++) largest = Math.max(largest, ink[l]);
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let p = 0; p < labels.length; p++) {
    const l = labels[p];
    if (!l || !content.data[p] || ink[l] < largest * 0.08) continue;
    const x = p % w;
    const y = (p - x) / w;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
};

type Box = { x: number; y: number; w: number; h: number };

/**
 * Walls, buildings and paths drawn only as lines are left out when the plan's
 * extent is measured (a wall line can run right up to the legend). Line
 * drawings that touch the plan are added back here, by at most 15 % per side.
 */
const extendByLines = (box: Box, lines: Mask): Box => {
  const { width: w } = lines;
  const { labels, sizes } = labelComponents(lines);
  const n = sizes.length;
  const bx0 = new Int32Array(n).fill(lines.width);
  const by0 = new Int32Array(n).fill(lines.height);
  const bx1 = new Int32Array(n).fill(-1);
  const by1 = new Int32Array(n).fill(-1);
  for (let p = 0; p < labels.length; p++) {
    const l = labels[p];
    if (!l) continue;
    const x = p % w;
    const y = (p - x) / w;
    if (x < bx0[l]) bx0[l] = x;
    if (x > bx1[l]) bx1[l] = x;
    if (y < by0[l]) by0[l] = y;
    if (y > by1[l]) by1[l] = y;
  }
  const reach = 0.15 * Math.max(box.w, box.h);
  let x0 = box.x;
  let y0 = box.y;
  let x1 = box.x + box.w;
  let y1 = box.y + box.h;
  for (let l = 1; l < n; l++) {
    const touches = bx1[l] >= box.x && bx0[l] <= box.x + box.w && by1[l] >= box.y && by0[l] <= box.y + box.h;
    if (!touches) continue;
    x0 = Math.min(x0, Math.max(bx0[l], box.x - reach));
    y0 = Math.min(y0, Math.max(by0[l], box.y - reach));
    x1 = Math.max(x1, Math.min(bx1[l] + 1, box.x + box.w + reach));
    y1 = Math.max(y1, Math.min(by1[l] + 1, box.y + box.h + reach));
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
};

const listGroups = async (doc: PDFDocumentProxy) => {
  const config = await doc.getOptionalContentConfig();
  const groups: { id: string; name: string }[] = [];
  for (const [id, group] of config) groups.push({ id: String(id), name: String(group?.name ?? id) });
  return groups;
};

/** Renders the page with only the given layers visible, onto white. */
const renderLayers = async (
  doc: PDFDocumentProxy,
  page: PDFPageProxy,
  allIds: string[],
  visibleIds: Set<string>,
  scale: number,
  rotation: number,
  /** Only this part of the page (pixels at `scale`); default the whole page. */
  region?: { x: number; y: number; w: number; h: number },
): Promise<ImageData> => {
  const config = await doc.getOptionalContentConfig();
  for (const id of allIds) config.setVisibility(id, visibleIds.has(id));
  const viewport = page.getViewport({ scale, rotation, offsetX: -(region?.x ?? 0), offsetY: -(region?.y ?? 0) });
  const canvas = document.createElement('canvas');
  canvas.width = region ? region.w : Math.round(viewport.width);
  canvas.height = region ? region.h : Math.round(viewport.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  await page.render({
    canvas,
    canvasContext: ctx,
    viewport,
    background: '#ffffff',
    optionalContentConfigPromise: Promise.resolve(config),
  }).promise;
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
};

/**
 * Reads all layers of the plan and assigns a material to each one (user
 * overrides first, then the Enea layer standard).
 */
export const surveyLayers = async (
  doc: PDFDocumentProxy,
  overrides: Record<string, LayerAssignment>,
  onProgress?: (message: string, fraction: number) => void,
): Promise<PlanLayer[]> => {
  const page = await doc.getPage(1);
  const groups = await listGroups(doc);
  const allIds = groups.map(g => g.id);
  const base = page.getViewport({ scale: 1 });
  const scale = 220 / Math.max(base.width, base.height);
  const layers: PlanLayer[] = [];

  for (let i = 0; i < groups.length; i++) {
    const g = groups[i];
    onProgress?.(`Reading layer: ${shortLayerName(g.name)}`, i / groups.length);
    const img = await renderLayers(doc, page, allIds, new Set([g.id]), scale, page.rotate);
    const mask = maskFromImageData(img, INK_THRESHOLD);
    let ink = 0;
    for (let p = 0; p < mask.data.length; p++) if (mask.data[p]) ink++;
    const b = bounds(mask);
    const coverage = ink / mask.data.length;
    const isFrame = !!b && b.w > mask.width * 0.92 && b.h > mask.height * 0.92 && coverage < 0.1;
    layers.push({
      id: g.id,
      name: g.name,
      shortName: shortLayerName(g.name),
      coverage,
      isFrame,
      assignment: resolveAssignment(g.name, overrides),
    });
  }
  return layers;
};

/**
 * One layer often holds the same hatch in two sizes – e.g. small pavers
 * around the pool and large slabs on the path. Measures the local ink density
 * (normalised to the area, so edges don't count as sparse) and, if it falls
 * into two clearly different groups, returns the sparse (coarse) part.
 */
const coarseHatchPart = (ink: Mask, area: Mask, pxPerMeter: number): Mask | null => {
  const r = Math.max(3, HATCH_SCALE_WINDOW_M * pxPerMeter);
  const dens = boxBlur(ink, r);
  const norm = boxBlur(area, r);
  const n = area.data.length;
  const value = new Float32Array(n).fill(-1);
  const hist = new Float64Array(64);
  let count = 0;
  for (let p = 0; p < n; p++) {
    if (!area.data[p] || norm.data[p] < 128) continue;
    const v = Math.min(1, dens.data[p] / norm.data[p]);
    value[p] = v;
    hist[Math.min(63, Math.floor(v * 64))]++;
    count++;
  }
  const minPx = HATCH_SCALE_MIN_M2 * pxPerMeter * pxPerMeter;
  if (count < 2 * minPx) return null;
  // Otsu threshold
  let total = 0;
  for (let i = 0; i < 64; i++) total += i * hist[i];
  let best = -1;
  let split = 0;
  let w0 = 0;
  let s0 = 0;
  for (let i = 0; i < 63; i++) {
    w0 += hist[i];
    s0 += i * hist[i];
    const w1 = count - w0;
    if (w0 === 0 || w1 === 0) continue;
    const m0 = s0 / w0;
    const m1 = (total - s0) / w1;
    const between = w0 * w1 * (m0 - m1) ** 2;
    if (between > best) { best = between; split = i; }
  }
  let c0 = 0; let c1 = 0; let n0 = 0; let n1 = 0;
  for (let i = 0; i < 64; i++) {
    if (i <= split) { n0 += hist[i]; c0 += (i + 0.5) * hist[i]; } else { n1 += hist[i]; c1 += (i + 0.5) * hist[i]; }
  }
  if (n0 < minPx || n1 < minPx || c1 / n1 < HATCH_SCALE_RATIO * (c0 / n0)) return null;
  // Two patterns give two separate peaks; one pattern that only varies
  // (moiré of a fine hatch) fills the range between them.
  const smooth = (i: number) => (hist[Math.max(0, i - 1)] + hist[i] + hist[Math.min(63, i + 1)]) / 3;
  let peak0 = 0; let peak1 = 0; let valley = Infinity;
  for (let i = 0; i < 64; i++) {
    const v = smooth(i);
    if (i <= split) peak0 = Math.max(peak0, v); else peak1 = Math.max(peak1, v);
  }
  for (let i = Math.floor(c0 / n0); i <= Math.floor(c1 / n1); i++) valley = Math.min(valley, smooth(i));
  if (valley > HATCH_SCALE_VALLEY * Math.min(peak0, peak1)) return null;
  const t = (split + 1) / 64;
  let coarse = createMask(area.width, area.height);
  for (let p = 0; p < n; p++) if (value[p] >= 0 && value[p] < t) coarse.data[p] = 255;
  // Smooth the border between the two patterns, keep it inside the area.
  coarse = boxBlur(coarse, r);
  for (let p = 0; p < n; p++) coarse.data[p] = coarse.data[p] >= 128 && area.data[p] ? 255 : 0;
  const { labels, sizes } = labelComponents(coarse);
  for (let p = 0; p < n; p++) if (labels[p] && sizes[labels[p]] < minPx) coarse.data[p] = 0;
  return isEmpty(coarse) ? null : coarse;
};

/**
 * Hatch → solid area. Sparse hatches (dots, wide crosses) stay full of gaps
 * with the fine closing; where the fine result covers little of what a
 * coarse closing finds, the coarse region is taken instead.
 */
const hatchArea = (ink: Mask, scale: number): Mask => {
  const fine = fillHoles(close(ink, Math.max(1, HATCH_CLOSE_PT * scale)), (HATCH_HOLE_PT * scale) ** 2);
  const coarse = fillHoles(close(ink, Math.max(2, HATCH_SPARSE_PT * scale)), (2 * HATCH_HOLE_PT * scale) ** 2);
  const { labels, sizes } = labelComponents(coarse);
  const covered = new Int32Array(sizes.length);
  for (let p = 0; p < labels.length; p++) if (labels[p] && fine.data[p]) covered[labels[p]]++;
  for (let p = 0; p < labels.length; p++) {
    const l = labels[p];
    if (l && covered[l] < 0.55 * sizes[l]) fine.data[p] = 255;
  }
  return fine;
};

const areaFromInk = (ink: Mask, mode: LayerMode, scale: number): Mask => {
  switch (mode) {
    case 'fill':
      return ink;
    case 'outline': {
      // Outline layers often carry their hatch too (no separate "_H" layer),
      // and an area is not always closed by its own outline.
      const area = fillOutlines(ink, 1);
      union(area, hatchArea(ink, scale));
      return area;
    }
    case 'small':
      return fillHoles(ink, (STONE_MAX_PT * scale) ** 2);
    case 'hatch':
    default:
      return hatchArea(ink, scale);
  }
};

const makeCanvas = (w: number, h: number) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
};

/** Frees a large canvas at once (browsers, Safari above all, cap the total canvas memory). */
const release = (c: HTMLCanvasElement) => {
  c.width = 0;
  c.height = 0;
};

/** Soft, large-scale light and dark patches so big areas look natural. */
const paintVariation = (ctx: CanvasRenderingContext2D, w: number, h: number, strength: number, seed: number) => {
  let s = seed;
  const rand = () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
  const n = 40;
  const size = Math.max(w, h);
  for (let i = 0; i < n; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const r = size * (0.04 + rand() * 0.12);
    const light = rand() > 0.5;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const a = strength * (0.5 + rand() * 0.5);
    g.addColorStop(0, light ? `rgba(255,255,220,${a})` : `rgba(20,50,10,${a})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
};

/**
 * The garden: the designed areas grown into one smooth shape (boundary layers
 * are rarely closed lines, so they can't outline it). Null when nothing is designed.
 */
const siteMask = (
  areas: Map<MaterialKey, Mask>,
  objectAreas: Map<MaterialKey, Mask>,
  pxPerMeter: number,
  W: number,
  H: number,
): Mask | null => {
  const design = createMask(W, H);
  // Lakes and rivers belong to the surroundings, even when they are drawn.
  for (const [key, m] of areas) if (key !== 'lines' && key !== 'water') union(design, m);
  // Existing trees often stand on the neighbours' side; they don't make the garden bigger.
  for (const [key, m] of objectAreas) if (key !== 'treesExisting') union(design, m);
  if (isEmpty(design)) return null;
  return fillHoles(close(dilate(design, 2 * pxPerMeter), 10 * pxPerMeter));
};

/**
 * Blurs and veils everything outside the site. `siteSoft` is the site, already
 * softened over HAZE_FALLOFF_M, at the size of `out`.
 */
const paintHaze = (out: HTMLCanvasElement, siteSoft: HTMLCanvasElement, pxPerMeter: number) => {
  const W = out.width;
  const H = out.height;
  // Blur by halving the image step by step and scaling it back up.
  const target = Math.max(2, HAZE_BLUR_M * pxPerMeter / 2);
  let small: HTMLCanvasElement = out;
  while (W / small.width < target && small.width > 8 && small.height > 8) {
    const half = makeCanvas(Math.ceil(small.width / 2), Math.ceil(small.height / 2));
    half.getContext('2d')!.drawImage(small, 0, 0, half.width, half.height);
    small = half;
  }
  const haze = makeCanvas(W, H);
  const hctx = haze.getContext('2d')!;
  hctx.imageSmoothingQuality = 'high';
  hctx.drawImage(small, 0, 0, W, H);
  hctx.globalAlpha = HAZE_ALPHA;
  hctx.fillStyle = HAZE_COLOR;
  hctx.fillRect(0, 0, W, H);
  hctx.globalAlpha = 1;
  // Cloudy light and dark patches, like out-of-focus trees and mist.
  paintVariation(hctx, W, H, 0.22, 9173);
  // Keep the haze only outside the (softened) site.
  hctx.globalCompositeOperation = 'destination-out';
  hctx.drawImage(siteSoft, 0, 0);
  out.getContext('2d')!.drawImage(haze, 0, 0);
  release(haze);
};

export const generateVisualPlan = async (
  doc: PDFDocumentProxy,
  layers: PlanLayer[],
  options: GenerateOptions,
): Promise<VisualPlanResult> => {
  const { scale, onProgress } = options;
  const page = await doc.getPage(1);
  const rotation = (page.rotate + options.rotation) % 360;
  const allIds = layers.map(l => l.id);

  // Group layers by material + mode – each group is rendered once.
  const groups = new Map<string, { material: MaterialKey; mode: LayerMode; ids: Set<string> }>();
  for (const l of layers) {
    if (l.isFrame || l.assignment.material === 'ignore') continue;
    const key = `${l.assignment.material}:${l.assignment.mode}`;
    if (!groups.has(key)) groups.set(key, { material: l.assignment.material, mode: l.assignment.mode, ids: new Set() });
    groups.get(key)!.ids.add(l.id);
    if (l.assignment.material === 'building' && ARCHITECTURE_LINES.test(l.shortName)) {
      // The architect's layer holds the walls too: keep them as full lines
      // on top of the filled building.
      if (!groups.has('lines:fill')) groups.set('lines:fill', { material: 'lines', mode: 'fill', ids: new Set() });
      groups.get('lines:fill')!.ids.add(l.id);
    }
  }

  const viewport = page.getViewport({ scale, rotation });
  const W = Math.round(viewport.width);
  const H = Math.round(viewport.height);
  const areas = new Map<MaterialKey, Mask>();
  const objectAreas = new Map<MaterialKey, Mask>();
  const inks = new Map<MaterialKey, Mask>();
  const pxPerMeter = (scale * PT_PER_M_AT_1) / options.planScale;

  const coarseParts: { from: MaterialKey; to: MaterialKey; mask: Mask }[] = [];
  // Layers per material, to draw their lines again at the output resolution.
  const inkIds = new Map<MaterialKey, Set<string>>();
  let legendCut: Mask | null = null;
  let step = 0;
  const totalSteps = groups.size + MATERIALS.length;
  for (const g of groups.values()) {
    const label = MATERIALS.find(m => m.key === g.material)?.label ?? g.material;
    onProgress?.(`Detecting areas: ${label}`, step++ / totalSteps);
    await yieldToBrowser();
    const img = await renderLayers(doc, page, allIds, g.ids, scale, rotation);
    const ink = maskFromImageData(img, INK_THRESHOLD);
    if (!inks.has(g.material)) inks.set(g.material, createMask(W, H));
    union(inks.get(g.material)!, ink);
    if (!inkIds.has(g.material)) inkIds.set(g.material, new Set());
    for (const id of g.ids) inkIds.get(g.material)!.add(id);
    if (g.mode === 'objects' && g.material !== 'lines') {
      const area = fillOutlines(ink, Math.max(1, Math.round(CROWN_CLOSE_PT * scale)));
      if (!objectAreas.has(g.material)) objectAreas.set(g.material, createMask(W, H));
      union(objectAreas.get(g.material)!, area);
      continue;
    }
    const area = g.material === 'lines' ? ink : areaFromInk(ink, g.mode, scale);
    const coarseKey = COARSE_HATCH[g.material];
    if (coarseKey && g.mode === 'hatch') {
      // Compare hatch sizes at a fixed resolution: too coarse a render blurs
      // the fine hatch, too fine a one makes every hatch look sparse.
      const mPerPt = options.planScale / PT_PER_M_AT_1;
      const aScale = Math.min(HATCH_SCALE_MAX_RENDER, HATCH_SCALE_PX_PER_M * mPerPt);
      let coarse: Mask | null;
      if (Math.abs(aScale / scale - 1) < 0.15) {
        coarse = coarseHatchPart(ink, area, pxPerMeter);
      } else {
        const aInk = maskFromImageData(await renderLayers(doc, page, allIds, g.ids, aScale, rotation), INK_THRESHOLD);
        const found = coarseHatchPart(aInk, areaFromInk(aInk, g.mode, aScale), aScale / mPerPt);
        coarse = found && resampleMask(found, W, H);
        if (coarse) for (let p = 0; p < coarse.data.length; p++) if (!area.data[p]) coarse.data[p] = 0;
      }
      if (coarse) coarseParts.push({ from: g.material, to: coarseKey, mask: coarse });
    }
    if (g.mode === 'outline' && g.material === 'building') {
      // Rooms are closed by walls except for their doors: bridge openings up
      // to a door width in metres, so the result is the same at every resolution.
      union(area, fillHoles(close(ink, Math.max(2, (DOOR_MAX_M / 2) * pxPerMeter))));
    }
    if (g.mode === 'outline' && PATH_MATERIALS.has(g.material)) {
      // Paths are often drawn as two open edge lines only: the strip
      // between edges up to PATH_MAX_M apart becomes path.
      union(area, close(ink, Math.max(2, (PATH_MAX_M / 2) * pxPerMeter)));
    }
    if (!areas.has(g.material)) areas.set(g.material, createMask(W, H));
    union(areas.get(g.material)!, area);
  }

  // Coarse hatch parts become their own material – also where the layer's
  // outline group fills the same area.
  for (const part of coarseParts) {
    const from = areas.get(part.from);
    if (from) subtract(from, part.mask);
    if (!areas.has(part.to)) areas.set(part.to, createMask(W, H));
    union(areas.get(part.to)!, part.mask);
  }

  // Crop to the drawn content, without the legend samples.
  const content = createMask(W, H);
  for (const [key, m] of areas) if (key !== 'lines') union(content, m);
  for (const m of objectAreas.values()) union(content, m);
  const plan = removeLegend(content);
  if (plan !== content) {
    const legend = createMask(W, H);
    for (let i = 0; i < legend.data.length; i++) if (content.data[i] && !plan.data[i]) legend.data[i] = 255;
    const cut = dilate(legend, Math.max(2, 4 * scale));
    for (const m of [...areas.values(), ...objectAreas.values(), ...inks.values()]) subtract(m, cut);
    legendCut = cut;
  }
  let box = mainDrawingBounds(plan) ?? { x: 0, y: 0, w: W, h: H };
  const lineMask = areas.get('lines');
  if (lineMask) box = extendByLines(box, lineMask);

  const crowns = new Map<MaterialKey, Crown[]>();
  for (const [key, mask] of objectAreas) {
    crowns.set(key, findCrowns(mask, Math.max(2, CROWN_MIN_M * pxPerMeter)));
  }
  const margin = Math.round(Math.max(W, H) * 0.02);
  const crop = {
    x: Math.max(0, box.x - margin),
    y: Math.max(0, box.y - margin),
    w: Math.min(W, box.x + box.w + margin) - Math.max(0, box.x - margin),
    h: Math.min(H, box.y + box.h + margin) - Math.max(0, box.y - margin),
  };

  // Water stays visible under nothing but itself: keep vegetation out of it.
  for (const wet of ['water', 'pool'] as MaterialKey[]) {
    const water = areas.get(wet);
    if (!water) continue;
    for (const key of [...materialsIn('ground', 'planting', 'grasses').filter(k => k !== 'reeds')]) {
      const m = areas.get(key);
      if (m) subtract(m, water);
    }
  }
  // Planting beds inside paved areas: a paving outline also encloses the
  // beds, so the planting is cut out of the hard surfaces.
  for (const green of [...materialsIn('planting', 'grasses', 'hedges'), 'meadow' as MaterialKey]) {
    const bed = areas.get(green);
    if (!bed) continue;
    for (const hard of materialsIn('paving', 'wood', 'soil')) {
      const m = areas.get(hard);
      if (m) subtract(m, bed);
    }
  }

  // Zones = the areas as the plan yields them, before any user edit: the
  // connected area of the topmost material at a pixel. They keep their
  // outline whatever material they are given later.
  const zoneSource = new Map<MaterialKey, Mask>();
  for (const key of EDITABLE_MATERIALS) {
    const m = areas.get(key);
    if (m && !isEmpty(m)) zoneSource.set(key, { ...m, data: new Uint8Array(m.data) });
  }
  const zoneOrder = MATERIALS.filter(m => zoneSource.has(m.key)).reverse();
  const zoneAtPixel = (px: number, py: number, search = 0) => {
    for (let r = 0; r <= search; r++) {
      for (const mat of zoneOrder) {
        const src = zoneSource.get(mat.key)!;
        const xi = Math.round(px);
        const yi = Math.round(py);
        // exact pixel first, then the ring at distance r
        const mask = r === 0
          ? (xi >= 0 && yi >= 0 && xi < W && yi < H && src.data[yi * W + xi] ? componentAt(src, xi, yi) : null)
          : componentAt(src, xi, yi, r);
        if (mask) {
          let first = 0;
          while (!mask.data[first]) first++;
          return { key: `${mat.key}:${first}`, material: mat.key, mask };
        }
      }
    }
    return null;
  };
  // Areas the user re-assigned by clicking on them, in order.
  const zoneMaterial = new Map<string, MaterialKey | 'none'>();
  for (const edit of options.zoneEdits ?? []) {
    const [px, py] = viewport.convertToViewportPoint(edit.x, edit.y);
    const zone = zoneAtPixel(px, py, Math.round(2 * scale));
    if (!zone) continue;
    const current = zoneMaterial.get(zone.key) ?? zone.material;
    if (current !== 'none') {
      const m = areas.get(current);
      if (m) subtract(m, zone.mask);
    }
    zoneMaterial.set(zone.key, edit.to);
    if (edit.to === 'none') continue;
    if (!areas.has(edit.to)) areas.set(edit.to, createMask(W, H));
    union(areas.get(edit.to)!, zone.mask);
  }

  // Painting happens on the cropped plan at the output resolution: k output
  // pixels per analysis pixel.
  let k = Math.max(1, (options.outputScale ?? scale) / scale);
  if (options.maxPixels) k = Math.max(1, Math.min(k, Math.sqrt(options.maxPixels / (crop.w * crop.h))));
  const OW = Math.round(crop.w * k);
  const OH = Math.round(crop.h * k);
  const outScale = scale * k;
  const outPxPerMeter = pxPerMeter * k;

  /** Draws an analysis-size canvas onto the output: cropped, scaled smoothly, optionally offset. */
  const drawUp = (ctx: CanvasRenderingContext2D, src: HTMLCanvasElement, dx = 0, dy = 0) => {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src, crop.x, crop.y, crop.w, crop.h, dx, dy, OW, OH);
  };
  /** A mask at output size with a crisp, anti-aliased edge: scaled smoothly, then sharpened. */
  const upMask = (mask: Mask): HTMLCanvasElement => {
    const c = makeCanvas(OW, OH);
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    drawUp(ctx, maskToCanvas(mask));
    const b = k >= 1.5 ? bounds(mask) : null;
    if (!b) return c;
    const x0 = Math.max(0, Math.floor((b.x - crop.x - 1) * k));
    const y0 = Math.max(0, Math.floor((b.y - crop.y - 1) * k));
    const x1 = Math.min(OW, Math.ceil((b.x + b.w - crop.x + 1) * k));
    const y1 = Math.min(OH, Math.ceil((b.y + b.h - crop.y + 1) * k));
    if (x1 <= x0 || y1 <= y0) return c;
    const img = ctx.getImageData(x0, y0, x1 - x0, y1 - y0);
    const gain = k / 1.5;
    const d = img.data;
    for (let i = 3; i < d.length; i += 4) {
      const a = d[i];
      if (a !== 0 && a !== 255) d[i] = (a - 128) * gain + 128; // clamped by the array
    }
    ctx.putImageData(img, x0, y0);
    return c;
  };
  /** A material's lines straight from the PDF at the output resolution – sharp at any zoom. */
  const vectorInk = async (key: MaterialKey, color: [number, number, number]): Promise<HTMLCanvasElement | null> => {
    const ids = inkIds.get(key);
    if (!ids) return null;
    const img = await renderLayers(doc, page, allIds, ids, outScale, rotation, { x: Math.round(crop.x * k), y: Math.round(crop.y * k), w: OW, h: OH });
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const dark = 255 - Math.min(d[i], d[i + 1], d[i + 2]);
      d[i] = color[0];
      d[i + 1] = color[1];
      d[i + 2] = color[2];
      d[i + 3] = dark < INK_THRESHOLD ? 0 : dark * 6; // light-grey plotted lines count fully, like the area masks
    }
    const c = makeCanvas(OW, OH);
    const ctx = c.getContext('2d')!;
    ctx.putImageData(img, 0, 0);
    // CAD lines are hairlines: give them a width in metres, as on the printed plan.
    const grow = Math.round((LINE_WIDTH_M * outPxPerMeter - 1) / 2);
    if (grow > 0) {
      const thin = makeCanvas(OW, OH);
      thin.getContext('2d')!.drawImage(c, 0, 0);
      for (let r = 1; r <= grow; r++) {
        for (const [dx, dy] of [[r, 0], [-r, 0], [0, r], [0, -r]]) ctx.drawImage(thin, dx, dy);
      }
      release(thin);
    }
    if (legendCut) {
      ctx.globalCompositeOperation = 'destination-out';
      drawUp(ctx, maskToCanvas(legendCut));
    }
    return c;
  };

  const out = makeCanvas(OW, OH);
  const octx = out.getContext('2d')!;
  const layer = makeCanvas(OW, OH);
  const lctx = layer.getContext('2d')!;
  const unit = outScale * 1.5;

  const paintMaterial = async (mat: MaterialDef, mask: Mask | null) => {
    if (mat.key === 'lines') {
      const ink = await vectorInk('lines', [80, 80, 76]);
      if (!ink) return;
      octx.globalAlpha = 0.5;
      octx.drawImage(ink, 0, 0);
      octx.globalAlpha = 1;
      release(ink);
      return;
    }
    const { tile, scale: tileScale, custom } = await createTextureTile(mat.key, unit, outPxPerMeter);

    if (mask && mat.shadow) {
      const sh = boxBlur(mask, Math.max(1, mat.shadow.blur * pxPerMeter));
      const off = mat.shadow.offset * outPxPerMeter;
      octx.globalAlpha = mat.shadow.alpha;
      drawUp(octx, maskToCanvas(sh, [25, 40, 20]), off * SHADOW_DIR[0], off * SHADOW_DIR[1]);
      octx.globalAlpha = 1;
    }

    lctx.globalCompositeOperation = 'source-over';
    lctx.clearRect(0, 0, OW, OH);
    const pattern = lctx.createPattern(tile, 'repeat')!;
    if (tileScale !== 1) pattern.setTransform(new DOMMatrix().scale(tileScale, tileScale));
    lctx.fillStyle = pattern;
    lctx.fillRect(0, 0, OW, OH);
    if (custom && mat.breakRepeat) {
      // A second, rotated and larger copy at half strength: the two grids
      // don't line up, so the repetition of the tile disappears.
      const second = lctx.createPattern(tile, 'repeat')!;
      second.setTransform(new DOMMatrix().rotate(37).scale(1.37, 1.37));
      lctx.globalAlpha = 0.5;
      lctx.fillStyle = second;
      lctx.fillRect(0, 0, OW, OH);
      lctx.globalAlpha = 1;
    }
    if (mat.variation) paintVariation(lctx, OW, OH, mat.variation, mat.key.length * 1013 + 7);

    if (mask) {
      if (mat.edgeShade) {
        const inner = boxBlur(mask, mat.edgeShade.radius * scale);
        const edge = createMask(W, H);
        for (let i = 0; i < edge.data.length; i++) {
          const v = mask.data[i] - inner.data[i];
          edge.data[i] = v > 0 ? Math.min(255, v * 2) : 0;
        }
        lctx.globalAlpha = mat.edgeShade.alpha;
        lctx.globalCompositeOperation = 'source-atop';
        drawUp(lctx, maskToCanvas(edge, mat.edgeShade.color ?? [20, 40, 10]));
        lctx.globalAlpha = 1;
      }
      lctx.globalCompositeOperation = 'destination-in';
      const edge = upMask(mask);
      lctx.drawImage(edge, 0, 0);
      release(edge);
      lctx.globalCompositeOperation = 'source-over';
    }
    octx.drawImage(layer, 0, 0);

    const ink = mat.keepLines ? await vectorInk(mat.key, [90, 90, 86]) : null;
    if (mat.keepLines && ink) {
      octx.globalAlpha = mat.keepLines;
      octx.drawImage(ink, 0, 0);
      octx.globalAlpha = 1;
      release(ink);
    }
  };

  /** Places a top-view cutout on every crown, with a soft drop shadow. */
  const paintCrowns = async (mat: MaterialDef, list: Crown[]) => {
    const setName = SPRITE_SET[mat.key] ?? 'shrub';
    const sprites = await loadSprites(setName);
    const accents = options.accents && setName === 'tree' ? await loadSprites('accent') : [];
    if (sprites.length === 0) {
      // Cutouts missing – paint the crowns with the texture instead.
      await paintMaterial(mat, objectAreas.get(mat.key) ?? null);
      return;
    }
    const sorted = [...list].sort((a, b) => b.r - a.r);

    // Shadows first so no crown is darkened by its neighbour's shadow.
    // Crown position and size on the output image.
    const at = (c: Crown) => ({ x: (c.x - crop.x) * k, y: (c.y - crop.y) * k, r: c.r * k });
    for (const c of sorted.map(at)) {
      const sx = c.x + c.r * 0.45 * SHADOW_DIR[0];
      const sy = c.y + c.r * 0.45 * SHADOW_DIR[1];
      const R = c.r * 1.25;
      const g = octx.createRadialGradient(sx, sy, R * 0.2, sx, sy, R);
      const a = mat.shadow?.alpha ?? 0.4;
      g.addColorStop(0, `rgba(25,40,20,${a})`);
      g.addColorStop(0.6, `rgba(25,40,20,${a * 0.65})`);
      g.addColorStop(1, 'rgba(25,40,20,0)');
      octx.fillStyle = g;
      octx.fillRect(sx - R, sy - R, 2 * R, 2 * R);
    }
    for (const c of sorted) {
      // Seed from PDF coordinates, so the choice is the same at every resolution.
      const h1 = hash(Math.round(c.x / scale / 4), Math.round(c.y / scale / 4));
      const h2 = hash(Math.round(c.y / scale / 4) + 17, Math.round(c.x / scale / 4) - 5);
      const pool = accents.length > 0 && h2 < ACCENT_SHARE ? accents : sprites;
      const img = pool[Math.floor(h1 * pool.length) % pool.length];
      const o = at(c);
      const R = o.r * 1.08;
      octx.save();
      octx.translate(o.x, o.y);
      octx.rotate(h2 * Math.PI * 2);
      octx.drawImage(img, -R, -R, 2 * R, 2 * R);
      octx.restore();
    }
  };

  for (const mat of MATERIALS) {
    onProgress?.(`Applying texture: ${mat.label}`, step++ / totalSteps);
    await yieldToBrowser();
    if (mat.key === 'lawn') {
      const drawnLawn = areas.get('lawn');
      const hasLawn = !!drawnLawn && !isEmpty(drawnLawn);
      const ground = options.ground ?? 'auto';
      if (ground === 'lawn' || (ground === 'auto' && !hasLawn)) {
        // Lawn is the ground everywhere; drawn lawn layers just add to it.
        await paintMaterial(mat, null);
      } else {
        // The plan draws its lawn itself: what is not drawn is surroundings.
        octx.fillStyle = NEUTRAL_GROUND;
        octx.fillRect(0, 0, OW, OH);
        paintVariation(octx, OW, OH, 0.05, 4242);
        if (hasLawn) await paintMaterial(mat, drawnLawn);
      }
      continue;
    }
    const mask = areas.get(mat.key);
    if (mask && !isEmpty(mask)) await paintMaterial(mat, mask);
    const list = crowns.get(mat.key);
    if (list && list.length > 0) await paintCrowns(mat, list);
  }

  // The garden stays sharp; around it the plan fades into soft, hazy surroundings.
  onProgress?.('Softening the surroundings', step / totalSteps);
  await yieldToBrowser();
  const site = siteMask(areas, objectAreas, pxPerMeter, W, H);
  if (site) {
    const soft = makeCanvas(OW, OH);
    drawUp(soft.getContext('2d')!, maskToCanvas(boxBlur(site, Math.max(1, HAZE_FALLOFF_M * pxPerMeter / 2))));
    paintHaze(out, soft, outPxPerMeter);
    release(soft);
  }
  release(layer);
  const result = out;

  // Hit testing: the zone under a pixel and the material it shows now.
  const zoneAt = (x: number, y: number): PlanZone | null => {
    if (x < 0 || y < 0 || x >= OW || y >= OH) return null;
    const px = Math.floor(x / k) + crop.x;
    const py = Math.floor(y / k) + crop.y;
    const [pdfX, pdfY] = viewport.convertToPdfPoint(px, py);
    const zone = zoneAtPixel(px, py);
    if (!zone) return { material: 'none', editable: false, x: pdfX, y: pdfY, highlight: null };
    const highlight = makeCanvas(crop.w, crop.h);
    highlight.getContext('2d')!.drawImage(maskToCanvas(zone.mask, [255, 200, 0]), crop.x, crop.y, crop.w, crop.h, 0, 0, crop.w, crop.h);
    const material = zoneMaterial.get(zone.key) ?? zone.material;
    return { material, editable: true, x: pdfX, y: pdfY, highlight };
  };

  const ground = options.ground ?? 'auto';
  const lawnGround = ground === 'lawn' || (ground === 'auto' && !(areas.get('lawn') && !isEmpty(areas.get('lawn')!)));
  const materials = MATERIALS.map(m => m.key).filter(key =>
    (key === 'lawn' && lawnGround)
    || (areas.has(key) && !isEmpty(areas.get(key)!))
    || (crowns.get(key)?.length ?? 0) > 0);

  const toCanvas = (x: number, y: number): [number, number] => {
    const [px, py] = viewport.convertToViewportPoint(x, y);
    return [(px - crop.x) * k, (py - crop.y) * k];
  };
  const siteBounds = site && bounds(site);
  const siteBox = siteBounds && {
    x: Math.max(0, siteBounds.x - crop.x) * k,
    y: Math.max(0, siteBounds.y - crop.y) * k,
    w: (Math.min(crop.w, siteBounds.x + siteBounds.w - crop.x) - Math.max(0, siteBounds.x - crop.x)) * k,
    h: (Math.min(crop.h, siteBounds.y + siteBounds.h - crop.y) - Math.max(0, siteBounds.y - crop.y)) * k,
  };

  onProgress?.('Done', 1);
  return { canvas: result, materials, zoneAt, toCanvas, northAngle: rotation, siteBox: siteBox && siteBox.w > 0 && siteBox.h > 0 ? siteBox : null };
};
