// Visual plan generator (prototype).
//
// Takes a CAD plan exported to PDF with its layers (optional content groups),
// renders each group of layers on its own, turns the linework/hatches into
// area masks and paints every area with the matching Enea texture.

import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist/types/src/display/api';
import {
  Mask, boxBlur, bounds, close, createMask, fillHoles, isEmpty, maskFromImageData, maskToCanvas, subtract, union,
} from './masks';
import {
  LayerAssignment, LayerMode, MATERIALS, MaterialDef, MaterialKey, resolveAssignment, shortLayerName,
} from './materials';
import { createTextureTile } from './textures';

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

export interface GenerateOptions {
  /** Pixels per PDF point. 0.6 ≈ 2000 px on the long side of an A0 sheet. */
  scale: number;
  rotation: Rotation;
  onProgress?: (message: string, fraction: number) => void;
}

const INK_THRESHOLD = 12;
const HATCH_CLOSE_PT = 8; // gap between hatch strokes that is bridged
const HATCH_HOLE_PT = 24; // leftover holes in hatches up to this size are filled
const STONE_MAX_PT = 22; // outlines up to this size count as stepping stones

const yieldToBrowser = () => new Promise(resolve => setTimeout(resolve, 0));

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

const areaFromInk = (ink: Mask, mode: LayerMode, scale: number): Mask => {
  switch (mode) {
    case 'fill':
      return ink;
    case 'outline':
      return fillHoles(ink);
    case 'small':
      return fillHoles(ink, (STONE_MAX_PT * scale) ** 2);
    case 'hatch':
    default: {
      const closed = close(ink, Math.max(1, HATCH_CLOSE_PT * scale));
      return fillHoles(closed, (HATCH_HOLE_PT * scale) ** 2);
    }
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
  }

  const viewport = page.getViewport({ scale, rotation });
  const W = Math.round(viewport.width);
  const H = Math.round(viewport.height);
  const areas = new Map<MaterialKey, Mask>();
  const inks = new Map<MaterialKey, Mask>();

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
    const area = g.material === 'lines' ? ink : areaFromInk(ink, g.mode, scale);
    if (!areas.has(g.material)) areas.set(g.material, createMask(W, H));
    union(areas.get(g.material)!, area);
  }

  // Crop to the drawn content.
  const content = createMask(W, H);
  for (const m of areas.values()) union(content, m);
  const box = bounds(content) ?? { x: 0, y: 0, w: W, h: H };
  const margin = Math.round(Math.max(W, H) * 0.02);
  const crop = {
    x: Math.max(0, box.x - margin),
    y: Math.max(0, box.y - margin),
    w: Math.min(W, box.x + box.w + margin) - Math.max(0, box.x - margin),
    h: Math.min(H, box.y + box.h + margin) - Math.max(0, box.y - margin),
  };

  // Water stays visible under nothing but itself: keep vegetation out of it.
  const water = areas.get('water');
  if (water) {
    for (const key of ['meadow', 'perennials', 'lawn'] as MaterialKey[]) {
      const m = areas.get(key);
      if (m) subtract(m, water);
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
    const { tile, scale: tileScale } = await createTextureTile(mat.key, unit);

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
        lctx.drawImage(maskToCanvas(edge, [20, 40, 10]), 0, 0);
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

  for (const mat of MATERIALS) {
    onProgress?.(`Textur auftragen: ${mat.label}`, step++ / totalSteps);
    await yieldToBrowser();
    if (mat.key === 'lawn') {
      // Lawn is the ground everywhere; drawn lawn layers just add to it.
      await paintMaterial(mat, null);
      continue;
    }
    const mask = areas.get(mat.key);
    if (!mask || isEmpty(mask)) continue;
    await paintMaterial(mat, mask);
  }

  const result = makeCanvas(crop.w, crop.h);
  result.getContext('2d')!.drawImage(out, crop.x, crop.y, crop.w, crop.h, 0, 0, crop.w, crop.h);
  onProgress?.('Fertig', 1);
  return result;
};
