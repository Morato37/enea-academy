// Labels on the visual plan and the A3 presentation sheet ("booklet page"):
// the plan framed under the enea header, area names in white with a soft dark
// glow, north arrow, page number and copyright – like the plans in our booklets.

import { jsPDF } from 'jspdf';
import { withBrandFonts } from '../pdfFonts';
import labelFontUrl from '../../assets/fonts/URWGrotesk-Regular.ttf?url';

/** A text on the plan, anchored at a PDF point (survives rotation and resolution changes). */
export interface PlanLabel {
  id: string;
  x: number;
  y: number;
  text: string;
}

const LABEL_STORAGE_KEY = 'enea.visualPlan.labels.v1';

export const loadLabels = (planKey: string): PlanLabel[] => {
  try {
    const all = JSON.parse(localStorage.getItem(LABEL_STORAGE_KEY) || '{}') as Record<string, PlanLabel[]>;
    return Array.isArray(all[planKey]) ? all[planKey] : [];
  } catch {
    return [];
  }
};

export const saveLabels = (planKey: string, labels: PlanLabel[]): void => {
  try {
    const all = JSON.parse(localStorage.getItem(LABEL_STORAGE_KEY) || '{}') as Record<string, PlanLabel[]>;
    if (labels.length) all[planKey] = labels;
    else delete all[planKey];
    localStorage.setItem(LABEL_STORAGE_KEY, JSON.stringify(all));
  } catch {
    /* storage full or blocked – labels just aren't remembered */
  }
};

// ── Label drawing ────────────────────────────────────────────────────────────

const LABEL_FONT = 'URWGrotesk-Regular';
let fontReady: Promise<string> | null = null;

/** Loads the house font for canvas text once; falls back to a system sans. */
const labelFontFamily = (): Promise<string> => {
  fontReady ??= (async () => {
    const fallback = '"Helvetica Neue", Arial, sans-serif';
    try {
      const face = new FontFace(LABEL_FONT, `url(${labelFontUrl})`, { weight: '400' });
      document.fonts.add(await face.load());
      return `"${LABEL_FONT}", ${fallback}`;
    } catch {
      return fallback;
    }
  })();
  return fontReady;
};

/** Label size as a share of the image width (about 13 pt on an A3 sheet). */
export const LABEL_SIZE = 0.012;

export interface LabelBox { id: string; x: number; y: number; w: number; h: number }

/**
 * Draws the labels centred on their points: white, with a soft dark
 * glow so they read on lawn and paving alike. Returns their boxes for hit testing.
 */
export const drawLabels = async (
  ctx: CanvasRenderingContext2D,
  labels: PlanLabel[],
  toCanvas: (x: number, y: number) => [number, number],
  fontPx: number,
): Promise<LabelBox[]> => {
  const family = await labelFontFamily();
  const boxes: LabelBox[] = [];
  ctx.save();
  ctx.font = `400 ${fontPx}px ${family}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const lineH = fontPx * 1.2;
  for (const label of labels) {
    const lines = label.text.split('\n').map(l => l.trim()).filter(Boolean);
    if (!lines.length) continue;
    const [cx, cy] = toCanvas(label.x, label.y);
    const top = cy - ((lines.length - 1) * lineH) / 2;
    const w = Math.max(...lines.map(l => ctx.measureText(l).width));
    // Glow: the text blurred in dark grey, twice for enough density.
    ctx.shadowColor = 'rgba(40, 40, 36, 0.75)';
    ctx.shadowBlur = fontPx * 0.9;
    ctx.fillStyle = 'rgba(70, 70, 64, 0.35)';
    for (let pass = 0; pass < 2; pass++) lines.forEach((l, i) => ctx.fillText(l, cx, top + i * lineH));
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#ffffff';
    lines.forEach((l, i) => ctx.fillText(l, cx, top + i * lineH));
    boxes.push({ id: label.id, x: cx - w / 2, y: top - lineH / 2, w, h: lines.length * lineH });
  }
  ctx.restore();
  return boxes;
};

/** Copy of the plan with its labels, at the size labels have on the sheet. */
export const planWithLabels = async (
  canvas: HTMLCanvasElement,
  labels: PlanLabel[],
  toCanvas: (x: number, y: number) => [number, number],
): Promise<{ canvas: HTMLCanvasElement; boxes: LabelBox[] }> => {
  const out = document.createElement('canvas');
  out.width = canvas.width;
  out.height = canvas.height;
  const ctx = out.getContext('2d')!;
  ctx.drawImage(canvas, 0, 0);
  const boxes = await drawLabels(ctx, labels, toCanvas, Math.max(10, canvas.width * LABEL_SIZE));
  return { canvas: out, boxes };
};

// ── A3 sheet ─────────────────────────────────────────────────────────────────

const PAGE_W = 420;
const MARGIN = 15;
const RIGHT = PAGE_W - MARGIN;
// Plan frame, in mm (as in the booklet pages)
const FRAME = { x: 12.5, y: 34, w: 395, h: 227 };
const LOGO_URL = '/enea-logo%20copy.png'; // "enea landscape design"
const MARK_URL = '/enea-mark.png';
const LOGO_W = 72;
const LOGO_TOP = 8.4;
const SUBTITLE_BASELINE = 21.5;
const FOOTER_BASELINE = 282.3;
const MARK_H = 3.4;
const TEXT: [number, number, number] = [55, 55, 55];
const SHEET_DPI = 200;
const LABEL_PT = 13;
/** Where the plan ends inside the frame, it fades into the hazy background over this share of the frame width. */
const EDGE_FADE = 0.05;

export interface SheetOptions {
  canvas: HTMLCanvasElement;
  labels: PlanLabel[];
  toCanvas: (x: number, y: number) => [number, number];
  /** Garden box in canvas pixels: the sheet is framed around it. */
  siteBox: { x: number; y: number; w: number; h: number } | null;
  /** e.g. "Peter | Design | Site plan" */
  subtitle: string;
  pageNumber: string;
  /** Degrees clockwise from up; null hides the arrow. */
  northAngle: number | null;
}

async function loadImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

/**
 * The plan as it fills the frame: zoomed so the garden fits with a little
 * margin and centred on it; where the image does not reach, a blurred, hazy
 * stretch of the plan continues the surroundings.
 */
async function frameImage(o: SheetOptions): Promise<HTMLCanvasElement> {
  const pxPerMm = SHEET_DPI / 25.4;
  const fw = Math.round(FRAME.w * pxPerMm);
  const fh = Math.round(FRAME.h * pxPerMm);
  const src = o.canvas;
  const site = o.siteBox ?? { x: 0, y: 0, w: src.width, h: src.height };
  const pad = 1.08;
  const s = Math.min(fw / (site.w * pad), fh / (site.h * pad));
  // Centre on the garden, but don't leave the image where it could cover the frame.
  const viewW = fw / s;
  const viewH = fh / s;
  const clamp = (v: number, size: number, view: number) => (view >= size ? (size - view) / 2 : Math.min(Math.max(v, 0), size - view));
  const vx = clamp(site.x + site.w / 2 - viewW / 2, src.width, viewW);
  const vy = clamp(site.y + site.h / 2 - viewH / 2, src.height, viewH);

  const frame = document.createElement('canvas');
  frame.width = fw;
  frame.height = fh;
  const ctx = frame.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  // Background: the whole plan, cover-scaled, very blurred – continues the haze.
  const bg = document.createElement('canvas');
  bg.width = 48;
  bg.height = Math.max(1, Math.round((48 * src.height) / src.width));
  bg.getContext('2d')!.drawImage(src, 0, 0, bg.width, bg.height);
  const cover = Math.max(fw / bg.width, fh / bg.height);
  ctx.drawImage(bg, (fw - bg.width * cover) / 2, (fh - bg.height * cover) / 2, bg.width * cover, bg.height * cover);
  // The plan itself, its edges faded where they end inside the frame (no hard seam).
  const ix = -vx * s;
  const iy = -vy * s;
  const iw = src.width * s;
  const ih = src.height * s;
  const plan = document.createElement('canvas');
  plan.width = fw;
  plan.height = fh;
  const pctx = plan.getContext('2d')!;
  pctx.imageSmoothingQuality = 'high';
  pctx.drawImage(src, ix, iy, iw, ih);
  const fade = fw * EDGE_FADE;
  pctx.globalCompositeOperation = 'destination-out';
  const edge = (x0: number, y0: number, x1: number, y1: number, rx: number, ry: number, rw: number, rh: number) => {
    const g = pctx.createLinearGradient(x0, y0, x1, y1);
    g.addColorStop(0, 'rgba(0,0,0,1)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    pctx.fillStyle = g;
    pctx.fillRect(rx, ry, rw, rh);
  };
  if (ix > 0.5) edge(ix, 0, ix + fade, 0, ix, 0, fade, fh);
  if (ix + iw < fw - 0.5) edge(ix + iw, 0, ix + iw - fade, 0, ix + iw - fade, 0, fade, fh);
  if (iy > 0.5) edge(0, iy, 0, iy + fade, 0, iy, fw, fade);
  if (iy + ih < fh - 0.5) edge(0, iy + ih, 0, iy + ih - fade, 0, iy + ih - fade, fw, fade);
  ctx.drawImage(plan, 0, 0);

  const toFrame = (x: number, y: number): [number, number] => {
    const [px, py] = o.toCanvas(x, y);
    return [(px - vx) * s, (py - vy) * s];
  };
  await drawLabels(ctx, o.labels, toFrame, (LABEL_PT / 72) * 25.4 * pxPerMm);
  return frame;
}

/** North arrow as in the booklets: a circle with a line pointing north. */
function drawNorthArrow(doc: jsPDF, cx: number, cy: number, angle: number) {
  const r = 3.2;
  const a = (angle * Math.PI) / 180;
  const dx = Math.sin(a);
  const dy = -Math.cos(a);
  doc.setDrawColor(...TEXT);
  doc.setLineWidth(0.3);
  doc.circle(cx, cy, r, 'S');
  doc.line(cx - dx * r * 0.55, cy - dy * r * 0.55, cx + dx * r * 1.6, cy + dy * r * 1.6);
  // small half-arrow head at the outer end
  const tx = cx + dx * r * 1.6;
  const ty = cy + dy * r * 1.6;
  doc.line(tx, ty, tx - dx * 1.1 - dy * 0.6, ty - dy * 1.1 + dx * 0.6);
}

export async function createVisualPlanSheet(o: SheetOptions): Promise<jsPDF> {
  const [frame, logo, mark] = await Promise.all([frameImage(o), loadImage(LOGO_URL), loadImage(MARK_URL)]);
  const doc = new jsPDF({ orientation: 'l', unit: 'mm', format: 'a3' });
  await withBrandFonts(doc);

  doc.addImage(frame.toDataURL('image/jpeg', 0.9), 'JPEG', FRAME.x, FRAME.y, FRAME.w, FRAME.h);

  // Header
  if (logo) doc.addImage(logo, 'PNG', RIGHT - LOGO_W, LOGO_TOP, LOGO_W, (LOGO_W * logo.naturalHeight) / logo.naturalWidth);
  doc.setFont('helvetica', 'light');
  doc.setFontSize(11);
  doc.setTextColor(...TEXT);
  if (o.subtitle.trim()) doc.text(o.subtitle.trim(), RIGHT, SUBTITLE_BASELINE, { align: 'right' });

  if (o.northAngle !== null) drawNorthArrow(doc, RIGHT - 3.5, FRAME.y + FRAME.h + 8, o.northAngle);

  // Footer
  doc.setFont('helvetica', 'light');
  doc.setFontSize(11);
  if (o.pageNumber.trim()) doc.text(o.pageNumber.trim(), MARGIN, FOOTER_BASELINE);
  const markW = mark ? (MARK_H * mark.naturalWidth) / mark.naturalHeight : 0;
  if (mark) doc.addImage(mark, 'PNG', RIGHT - markW, FOOTER_BASELINE - MARK_H + 0.35, markW, MARK_H);
  doc.setFontSize(8);
  doc.text(`© ${new Date().getFullYear()}`, RIGHT - markW - (mark ? 1.6 : 0), FOOTER_BASELINE, { align: 'right' });
  return doc;
}
