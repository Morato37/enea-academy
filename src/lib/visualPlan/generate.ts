// Visual plan generator (prototype).
//
// Takes a CAD plan exported to PDF with its layers (optional content groups),
// renders each group of layers on its own, turns the linework/hatches into
// area masks and paints every area with the matching Enea texture.

import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist/types/src/display/api';
import {
  Mask, boxBlur, bounds, close, createMask, dilate, fillHoles, fillOutlines, isEmpty, labelComponents, maskFromImageData, maskToCanvas,
  subtract, union,
} from './masks';
import {
  LayerAssignment, LayerMode, MATERIALS, MaterialDef, MaterialKey, resolveAssignment, shortLayerName,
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
  /** Pixels per PDF point. 0.6 ≈ 2000 px on the long side of an A0 sheet. */
  scale: number;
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
  onProgress?: (message: string, fraction: number) => void;
}

const INK_THRESHOLD = 12;
const HATCH_CLOSE_PT = 8; // gap between hatch strokes that is bridged
const HATCH_HOLE_PT = 24; // leftover holes in hatches up to this size are filled
const HATCH_SPARSE_PT = 18; // gap bridged for sparse dot / cross hatches
const STONE_MAX_PT = 22; // outlines up to this size count as stepping stones
const CROWN_CLOSE_PT = 2; // gaps in crown outlines (dashed circles) that are bridged
const CROWN_MIN_M = 0.3; // smallest crown radius in metres
const PATH_MAX_M = 6; // widest path (metres) that is recognised from its two edge lines alone
/** Architect's linework layers that are both building area and wall lines. */
const ARCHITECTURE_LINES = /^\d{3}\.\d{1,3}_A_ARC_Architecture$/i;
const PATH_MATERIALS = new Set<MaterialKey>(['paving', 'slabs', 'pavers', 'wood']);
const ACCENT_SHARE = 0.12; // share of new trees drawn as red / flowering accents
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
): Promise<ImageData> => {
  const config = await doc.getOptionalContentConfig();
  for (const id of allIds) config.setVisibility(id, visibleIds.has(id));
  const viewport = page.getViewport({ scale, rotation });
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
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
    onProgress?.(`Layer lesen: ${shortLayerName(g.name)}`, i / groups.length);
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

export const generateVisualPlan = async (
  doc: PDFDocumentProxy,
  layers: PlanLayer[],
  options: GenerateOptions,
): Promise<HTMLCanvasElement> => {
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

  let step = 0;
  const totalSteps = groups.size + MATERIALS.length;
  for (const g of groups.values()) {
    const label = MATERIALS.find(m => m.key === g.material)?.label ?? g.material;
    onProgress?.(`Flächen erkennen: ${label}`, step++ / totalSteps);
    await yieldToBrowser();
    const img = await renderLayers(doc, page, allIds, g.ids, scale, rotation);
    const ink = maskFromImageData(img, INK_THRESHOLD);
    if (!inks.has(g.material)) inks.set(g.material, createMask(W, H));
    union(inks.get(g.material)!, ink);
    if (g.mode === 'objects' && g.material !== 'lines') {
      const area = fillOutlines(ink, Math.max(1, Math.round(CROWN_CLOSE_PT * scale)));
      if (!objectAreas.has(g.material)) objectAreas.set(g.material, createMask(W, H));
      union(objectAreas.get(g.material)!, area);
      continue;
    }
    const area = g.material === 'lines' ? ink : areaFromInk(ink, g.mode, scale);
    if (g.mode === 'outline' && PATH_MATERIALS.has(g.material)) {
      // Paths are often drawn as two open edge lines only: the strip
      // between edges up to PATH_MAX_M apart becomes path.
      union(area, close(ink, Math.max(2, (PATH_MAX_M / 2) * pxPerMeter)));
    }
    if (!areas.has(g.material)) areas.set(g.material, createMask(W, H));
    union(areas.get(g.material)!, area);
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
    for (const key of ['meadow', 'perennials', 'flowers', 'lawn'] as MaterialKey[]) {
      const m = areas.get(key);
      if (m) subtract(m, water);
    }
  }
  // Planting beds inside paved areas: a paving outline also encloses the
  // beds, so the planting is cut out of the hard surfaces.
  for (const green of ['perennials', 'flowers', 'hedge', 'taxus', 'meadow', 'reeds'] as MaterialKey[]) {
    const bed = areas.get(green);
    if (!bed) continue;
    for (const hard of ['paving', 'slabs', 'pavers', 'stones', 'wood'] as MaterialKey[]) {
      const m = areas.get(hard);
      if (m) subtract(m, bed);
    }
  }

  const out = makeCanvas(W, H);
  const octx = out.getContext('2d')!;
  const layer = makeCanvas(W, H);
  const lctx = layer.getContext('2d')!;
  const unit = scale * 1.5;

  const paintMaterial = async (mat: MaterialDef, mask: Mask | null) => {
    if (mat.key === 'lines') {
      const ink = inks.get('lines');
      if (!ink) return;
      octx.globalAlpha = 0.5;
      octx.drawImage(maskToCanvas(ink, [80, 80, 76]), 0, 0);
      octx.globalAlpha = 1;
      return;
    }
    const { tile, scale: tileScale, custom } = await createTextureTile(mat.key, unit, pxPerMeter);

    if (mask && mat.shadow) {
      const sh = boxBlur(mask, mat.shadow.blur * scale);
      octx.globalAlpha = mat.shadow.alpha;
      octx.drawImage(maskToCanvas(sh, [25, 40, 20]), mat.shadow.offset * scale, mat.shadow.offset * scale);
      octx.globalAlpha = 1;
    }

    lctx.globalCompositeOperation = 'source-over';
    lctx.clearRect(0, 0, W, H);
    const pattern = lctx.createPattern(tile, 'repeat')!;
    if (tileScale !== 1) pattern.setTransform(new DOMMatrix().scale(tileScale, tileScale));
    lctx.fillStyle = pattern;
    lctx.fillRect(0, 0, W, H);
    if (custom && mat.breakRepeat) {
      // A second, rotated and larger copy at half strength: the two grids
      // don't line up, so the repetition of the tile disappears.
      const second = lctx.createPattern(tile, 'repeat')!;
      second.setTransform(new DOMMatrix().rotate(37).scale(1.37, 1.37));
      lctx.globalAlpha = 0.5;
      lctx.fillStyle = second;
      lctx.fillRect(0, 0, W, H);
      lctx.globalAlpha = 1;
    }
    if (mat.variation) paintVariation(lctx, W, H, mat.variation, mat.key.length * 1013 + 7);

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
        lctx.drawImage(maskToCanvas(edge, mat.edgeShade.color ?? [20, 40, 10]), 0, 0);
        lctx.globalAlpha = 1;
      }
      lctx.globalCompositeOperation = 'destination-in';
      lctx.drawImage(maskToCanvas(boxBlur(mask, Math.max(1, 0.5 * scale))), 0, 0);
      lctx.globalCompositeOperation = 'source-over';
    }
    octx.drawImage(layer, 0, 0);

    const ink = inks.get(mat.key);
    if (mat.keepLines && ink) {
      octx.globalAlpha = mat.keepLines;
      octx.drawImage(maskToCanvas(ink, [90, 90, 86]), 0, 0);
      octx.globalAlpha = 1;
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
    for (const c of sorted) {
      const off = c.r * 0.3;
      const R = c.r * 1.15;
      const g = octx.createRadialGradient(c.x + off, c.y + off, R * 0.3, c.x + off, c.y + off, R);
      const a = mat.shadow?.alpha ?? 0.4;
      g.addColorStop(0, `rgba(25,40,20,${a})`);
      g.addColorStop(0.7, `rgba(25,40,20,${a * 0.6})`);
      g.addColorStop(1, 'rgba(25,40,20,0)');
      octx.fillStyle = g;
      octx.fillRect(c.x + off - R, c.y + off - R, 2 * R, 2 * R);
    }
    for (const c of sorted) {
      // Seed from PDF coordinates, so the choice is the same at every resolution.
      const h1 = hash(Math.round(c.x / scale / 4), Math.round(c.y / scale / 4));
      const h2 = hash(Math.round(c.y / scale / 4) + 17, Math.round(c.x / scale / 4) - 5);
      const pool = accents.length > 0 && h2 < ACCENT_SHARE ? accents : sprites;
      const img = pool[Math.floor(h1 * pool.length) % pool.length];
      const R = c.r * 1.08;
      octx.save();
      octx.translate(c.x, c.y);
      octx.rotate(h2 * Math.PI * 2);
      octx.drawImage(img, -R, -R, 2 * R, 2 * R);
      octx.restore();
    }
  };

  for (const mat of MATERIALS) {
    onProgress?.(`Textur auftragen: ${mat.label}`, step++ / totalSteps);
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
        octx.fillRect(0, 0, W, H);
        paintVariation(octx, W, H, 0.05, 4242);
        if (hasLawn) await paintMaterial(mat, drawnLawn);
      }
      continue;
    }
    const mask = areas.get(mat.key);
    if (mask && !isEmpty(mask)) await paintMaterial(mat, mask);
    const list = crowns.get(mat.key);
    if (list && list.length > 0) await paintCrowns(mat, list);
  }

  const result = makeCanvas(crop.w, crop.h);
  result.getContext('2d')!.drawImage(out, crop.x, crop.y, crop.w, crop.h, 0, 0, crop.w, crop.h);
  onProgress?.('Fertig', 1);
  return result;
};
