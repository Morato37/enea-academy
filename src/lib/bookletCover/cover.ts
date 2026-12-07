import { GState, jsPDF } from 'jspdf';
import extraLightFontUrl from '../../assets/fonts/URWGrotesk-ExtraLight.ttf?url';
import { loadImageForCanvas } from '../pdf';
import { applyBrandFonts, preloadBrandFonts } from '../pdfFonts';

/**
 * Booklet cover, landscape, after the enea booklet template (layout in A4 mm; the PDF is A3):
 *   picture over the whole page (dark grey #404041 without a picture),
 *   "enea landscape design" logo top right,
 *   project name, "document type - date" and location right-aligned at about two thirds height,
 *   "© year enea" bottom right. All text white, URW Grotesk ExtraLight.
 * The same layout (in mm) draws the preview/PNG on a canvas and the PDF with jsPDF.
 */

export type CoverLanguage = 'de' | 'en';

export interface CoverData {
  title: string;
  documentType: string;
  dateText: string;
  location: string;
  language: CoverLanguage;
  imageUrl: string | null;
  /** 0–80: darkens the picture by this many percent. */
  shade: number;
}

export const COVER_DEFAULTS: Record<CoverLanguage, { title: string; documentType: string; location: string }> = {
  de: { title: 'Projektname', documentType: 'Konzeptpräsentation', location: 'Stadt, Land' },
  en: { title: 'Project name', documentType: 'Concept presentation', location: 'City, Country' },
};

// --- layout in mm, measured on the template ---------------------------------------------------
const PAGE_W = 297;
const PAGE_H = 210;
const RIGHT = 288.0;
/** Text sits a little further right than the logo: the glyphs' side bearing leaves a gap. */
const TEXT_RIGHT = 288.6;
const MAX_TEXT_W = 200;
const BACKGROUND = '#404041';
const PT = 25.4 / 72; // mm per point
const LOGO = { top: 8.7, h: 7.3 };
const TITLE = { size: 25.5, baseline: 138.8 };
const LINE2 = { size: 13, baseline: 148.9 };
const LINE3 = { size: 13, baseline: 154.2 };
const FOOTER = { markH: 2.5, markBottom: 201.0, textSize: 6.5, textBaseline: 200.8, gap: 1.6 };
/** The PDF is A3 landscape; the layout above is in A4 mm and is scaled up. */
const PDF_PAGE = { w: 420, h: 297 };
const PDF_DPI = 200;

const LOGO_URL = '/enea-logo%20copy.png'; // "enea landscape design", grey on transparent
const MARK_URL = '/enea-mark.png'; // "enea", grey on transparent
const CANVAS_FONT = 'EneaCoverExtraLight';

export function secondLine(d: Pick<CoverData, 'documentType' | 'dateText'>): string {
  return [d.documentType, d.dateText].map(t => t.trim()).filter(Boolean).join(' - ');
}

// --- assets ------------------------------------------------------------------------------------

type WhiteLogo = { canvas: HTMLCanvasElement; ratio: number };

function loadPlainImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Could not load ${src}`));
    img.src = src;
  });
}

/** The grey logo files recoloured white (alpha kept). */
async function whiteLogo(src: string): Promise<WhiteLogo | null> {
  try {
    const img = await loadPlainImage(src);
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0);
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    return { canvas, ratio: img.naturalWidth / img.naturalHeight };
  } catch {
    return null;
  }
}

let logosPromise: Promise<{ logo: WhiteLogo | null; mark: WhiteLogo | null }> | null = null;
function loadLogos() {
  if (!logosPromise) logosPromise = Promise.all([whiteLogo(LOGO_URL), whiteLogo(MARK_URL)]).then(([logo, mark]) => ({ logo, mark }));
  return logosPromise;
}

let fontPromise: Promise<boolean> | null = null;
/** URW Grotesk ExtraLight for the canvas preview (the PDF embeds the font itself). */
function loadCanvasFont(): Promise<boolean> {
  if (!fontPromise) {
    fontPromise = (async () => {
      try {
        const face = new FontFace(CANVAS_FONT, `url(${extraLightFontUrl})`);
        await face.load();
        document.fonts.add(face);
        return true;
      } catch {
        return false;
      }
    })();
  }
  return fontPromise;
}

export interface CoverAssets {
  image: HTMLImageElement | null;
  logo: WhiteLogo | null;
  mark: WhiteLogo | null;
  fontReady: boolean;
  /** Set when the picture could not be loaded. */
  imageError: string | null;
  release: () => void;
}

/** Loads picture, logos and font. A picture that cannot be loaded leaves the grey background. */
export async function loadCoverAssets(imageUrl: string | null): Promise<CoverAssets> {
  const [{ logo, mark }, fontReady, picture] = await Promise.all([
    loadLogos(),
    loadCanvasFont(),
    imageUrl
      ? loadImageForCanvas(imageUrl).then(
        r => ({ ...r, error: null as string | null }),
        (e: unknown) => ({ img: null, release: () => {}, error: e instanceof Error ? e.message : String(e) }))
      : Promise.resolve({ img: null, release: () => {}, error: null as string | null }),
  ]);
  return { image: picture.img, logo, mark, fontReady, imageError: picture.error, release: picture.release };
}

// --- drawing helpers ---------------------------------------------------------------------------

/** Source rectangle of an image cropped like CSS object-fit: cover to the given ratio. */
function coverCrop(img: HTMLImageElement, ratio: number) {
  let sw = img.naturalWidth;
  let sh = img.naturalHeight;
  if (sw / sh > ratio) sw = sh * ratio;
  else sh = sw / ratio;
  return { sx: (img.naturalWidth - sw) / 2, sy: (img.naturalHeight - sh) / 2, sw, sh };
}

function copyrightText(): string {
  return `© ${new Date().getFullYear()}`;
}

// --- canvas (preview and PNG) ------------------------------------------------------------------

/** Draws the cover on a canvas at `pxPerMm` (e.g. 4 for the preview, 11.8 for 300 dpi). */
export function drawCoverCanvas(canvas: HTMLCanvasElement, data: CoverData, assets: CoverAssets, pxPerMm: number) {
  const k = pxPerMm;
  canvas.width = Math.round(PAGE_W * k);
  canvas.height = Math.round(PAGE_H * k);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.fillStyle = BACKGROUND;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (assets.image) {
    const c = coverCrop(assets.image, PAGE_W / PAGE_H);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(assets.image, c.sx, c.sy, c.sw, c.sh, 0, 0, canvas.width, canvas.height);
  }
  if (data.shade > 0) {
    ctx.fillStyle = `rgba(0,0,0,${Math.min(80, data.shade) / 100})`;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  if (assets.logo) {
    const h = LOGO.h * k;
    const w = h * assets.logo.ratio;
    ctx.drawImage(assets.logo.canvas, RIGHT * k - w, LOGO.top * k, w, h);
  }

  const family = assets.fontReady ? `"${CANVAS_FONT}"` : 'sans-serif';
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'alphabetic';
  const text = (value: string, sizePt: number, baselineMm: number, rightMm = TEXT_RIGHT, maxW = MAX_TEXT_W) => {
    if (!value) return;
    let size = sizePt * PT * k;
    ctx.font = `${size}px ${family}`;
    const width = ctx.measureText(value).width;
    if (width > maxW * k) {
      size *= (maxW * k) / width;
      ctx.font = `${size}px ${family}`;
    }
    ctx.fillText(value, rightMm * k, baselineMm * k);
  };

  text(data.title.trim(), TITLE.size, TITLE.baseline);
  text(secondLine(data), LINE2.size, LINE2.baseline);
  text(data.location.trim(), LINE3.size, LINE3.baseline);

  if (assets.mark) {
    const h = FOOTER.markH * k;
    const w = h * assets.mark.ratio;
    ctx.drawImage(assets.mark.canvas, TEXT_RIGHT * k - w, FOOTER.markBottom * k - h, w, h);
    text(copyrightText(), FOOTER.textSize, FOOTER.textBaseline, TEXT_RIGHT - w / k - FOOTER.gap, 40);
  } else {
    text(`${copyrightText()} enea`, FOOTER.textSize, FOOTER.textBaseline, TEXT_RIGHT, 40);
  }
}

export function coverFileName(data: CoverData, ext: string): string {
  const base = (data.title.trim() || 'Booklet cover').replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, '_');
  return `Cover_${base}.${ext}`;
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** PNG at 300 dpi (3508 × 2480 px). */
export async function exportCoverPng(data: CoverData): Promise<string | null> {
  const assets = await loadCoverAssets(data.imageUrl);
  try {
    const canvas = document.createElement('canvas');
    drawCoverCanvas(canvas, data, assets, 300 / 25.4);
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
    if (blob) download(blob, coverFileName(data, 'png'));
    return assets.imageError;
  } finally {
    assets.release();
  }
}

// --- PDF ---------------------------------------------------------------------------------------

/**
 * A3 landscape PDF (420 × 297 mm) with the picture embedded as JPEG and the text as real
 * (selectable) text. A3 has the same proportions as A4, so the A4 layout is scaled by S.
 */
export async function exportCoverPdf(data: CoverData): Promise<string | null> {
  const assets = await loadCoverAssets(data.imageUrl);
  try {
    const S = PDF_PAGE.w / PAGE_W;
    const W = PDF_PAGE.w;
    const H = PDF_PAGE.h;
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a3' });
    const branded = (await preloadBrandFonts()) && applyBrandFonts(doc);

    doc.setFillColor(64, 64, 65);
    doc.rect(0, 0, W, H, 'F');
    if (assets.image) {
      const c = coverCrop(assets.image, W / H);
      const canvas = document.createElement('canvas');
      canvas.width = Math.round((W / 25.4) * PDF_DPI);
      canvas.height = Math.round((H / 25.4) * PDF_DPI);
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(assets.image, c.sx, c.sy, c.sw, c.sh, 0, 0, canvas.width, canvas.height);
        doc.addImage(canvas.toDataURL('image/jpeg', 0.9), 'JPEG', 0, 0, W, H);
      }
    }
    if (data.shade > 0) {
      doc.saveGraphicsState();
      doc.setGState(new GState({ opacity: Math.min(80, data.shade) / 100 }));
      doc.setFillColor(0, 0, 0);
      doc.rect(0, 0, W, H, 'F');
      doc.restoreGraphicsState();
    }

    if (assets.logo) {
      const h = LOGO.h * S;
      const w = h * assets.logo.ratio;
      doc.addImage(assets.logo.canvas.toDataURL('image/png'), 'PNG', RIGHT * S - w, LOGO.top * S, w, h);
    }

    doc.setFont('helvetica', branded ? 'extralight' : 'normal');
    doc.setTextColor(255, 255, 255);
    // Positions and sizes in the A4 layout's units; scaled to A3 here.
    const text = (value: string, sizePt: number, baselineMm: number, rightMm = TEXT_RIGHT, maxW = MAX_TEXT_W) => {
      if (!value) return;
      doc.setFontSize(sizePt * S);
      const width = doc.getTextWidth(value);
      if (width > maxW * S) doc.setFontSize((sizePt * S * maxW * S) / width);
      doc.text(value, rightMm * S, baselineMm * S, { align: 'right' });
    };
    text(data.title.trim(), TITLE.size, TITLE.baseline);
    text(secondLine(data), LINE2.size, LINE2.baseline);
    text(data.location.trim(), LINE3.size, LINE3.baseline);

    if (assets.mark) {
      const w = FOOTER.markH * assets.mark.ratio; // in A4 mm
      doc.addImage(assets.mark.canvas.toDataURL('image/png'), 'PNG',
        (TEXT_RIGHT - w) * S, (FOOTER.markBottom - FOOTER.markH) * S, w * S, FOOTER.markH * S);
      text(copyrightText(), FOOTER.textSize, FOOTER.textBaseline, TEXT_RIGHT - w - FOOTER.gap, 40);
    } else {
      text(`${copyrightText()} enea`, FOOTER.textSize, FOOTER.textBaseline, TEXT_RIGHT, 40);
    }

    doc.save(coverFileName(data, 'pdf'));
    return assets.imageError;
  } finally {
    assets.release();
  }
}
