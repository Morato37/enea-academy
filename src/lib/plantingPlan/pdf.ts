import { GState, jsPDF } from 'jspdf';
import { withBrandFonts } from '../pdfFonts';
import { groupLinks, matureDiameter } from './layout';
import { POT_DIAMETER_CM } from './sizes';
import { textColorOn } from './colors';
import { isInvasiveIn } from '../invasive';
import { drawInvasiveKey, drawInvasiveMark } from '../invasivePdf';
import type { PlanSpecies, PlantingLayout, PlantRole } from './types';

/**
 * Planting plan as an A3 landscape PDF: the plan to scale on the left, logo, project line,
 * legend and summary on the right (same header and footer as the other enea exports).
 */

export interface PlantingPlanPdfOptions {
  projectName?: string | null;
  areaM2: number;
  species: PlanSpecies[];
  /** Display colour per species (same order as species). */
  colors: string[];
  counts: number[];
  layout: PlantingLayout;
  showMature: boolean;
  showLinks: boolean;
  showGrid: boolean;
  showNumbers: boolean;
  /** Country of the project site: species on its invasive list are marked in the legend. */
  siteCountry?: string | null;
}

const PAGE_W = 420;
const MARGIN = 15;
const RIGHT = PAGE_W - MARGIN;

// Plan area (left) and side panel (right), in mm
const PLAN_X = MARGIN;
const PLAN_Y = 34;
const PLAN_W = 272;
const PLAN_H = 222;
const PANEL_X = 302;

const LOGO_URL = '/enea-logo%20copy.png'; // "enea landscape design"
const MARK_URL = '/enea-mark.png';
const LOGO_W = 72;
const LOGO_TOP = 8.4;
const SUBTITLE_BASELINE = 21.5;
const FOOTER_BASELINE = 282.3;
const MARK_H = 3.4;

const TEXT: [number, number, number] = [55, 55, 55];
const MUTED: [number, number, number] = [120, 120, 120];
const ROLES: PlantRole[] = ['Structural', 'Companion', 'Ground Cover', 'Free Floaters'];

/** Usual drawing scales; the most detailed one that fits the plan area is used. */
const SCALES = [10, 20, 25, 50, 75, 100, 125, 200, 250, 500, 1000];

async function loadPng(url: string, maxWidth = 1400): Promise<{ data: string; ratio: number } | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise(resolve => {
      const img = new Image();
      const objectUrl = URL.createObjectURL(blob);
      img.onload = () => {
        const scale = Math.min(1, maxWidth / img.naturalWidth);
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.naturalWidth * scale);
        canvas.height = Math.round(img.naturalHeight * scale);
        const ctx = canvas.getContext('2d');
        if (ctx) { ctx.imageSmoothingQuality = 'high'; ctx.drawImage(img, 0, 0, canvas.width, canvas.height); }
        URL.revokeObjectURL(objectUrl);
        resolve({ data: canvas.toDataURL('image/png'), ratio: img.naturalWidth / img.naturalHeight });
      };
      img.onerror = () => { URL.revokeObjectURL(objectUrl); resolve(null); };
      img.src = objectUrl;
    });
  } catch {
    return null;
  }
}

/** Shortens text with an ellipsis so it fits the given width. */
function fit(doc: jsPDF, text: string, width: number): string {
  if (doc.getTextWidth(text) <= width) return text;
  let t = text;
  while (t.length > 1 && doc.getTextWidth(`${t}…`) > width) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}

const fmt = (v: number, digits = 1) => v.toLocaleString('en', { maximumFractionDigits: digits });

export async function createPlantingPlanPdf(o: PlantingPlanPdfOptions): Promise<jsPDF> {
  const { layout, species, colors, counts } = o;
  const { bed, plants } = layout;
  const [logo, mark] = await Promise.all([loadPng(LOGO_URL), loadPng(MARK_URL)]);

  const doc = new jsPDF({ orientation: 'l', unit: 'mm', format: 'a3' });
  await withBrandFonts(doc);
  const opacity = (fill: number, stroke = fill) => doc.setGState(new GState({ opacity: fill, 'stroke-opacity': stroke }));

  // ── Scale: room for the bed, mature spreads reaching over the edge, and the dimension lines ──
  const overhang = species.reduce((m, s) => Math.max(m, matureDiameter(s) / 2), 0);
  const needW = bed.widthCm + 2 * overhang;
  const needH = bed.heightCm + 2 * overhang;
  const availW = PLAN_W - 16;
  const availH = PLAN_H - 26;
  const scale = SCALES.find(n => (needW * 10) / n <= availW && (needH * 10) / n <= availH) ?? SCALES[SCALES.length - 1];
  const k = 10 / scale; // mm on paper per cm in the bed
  const ox = PLAN_X + (availW - bed.widthCm * k) / 2;
  const oy = PLAN_Y + 10 + (availH - bed.heightCm * k) / 2;
  const X = (cm: number) => ox + cm * k;
  const Y = (cm: number) => oy + cm * k;

  // ── Plan ──
  if (o.showGrid) {
    for (let x = 0; x <= bed.widthCm; x += bed.gridCm) {
      const metre = x % 100 === 0;
      doc.setDrawColor(metre ? 190 : 222);
      doc.setLineWidth(metre ? 0.15 : 0.08);
      doc.line(X(x), Y(0), X(x), Y(bed.heightCm));
    }
    for (let y = 0; y <= bed.heightCm; y += bed.gridCm) {
      const metre = y % 100 === 0;
      doc.setDrawColor(metre ? 190 : 222);
      doc.setLineWidth(metre ? 0.15 : 0.08);
      doc.line(X(0), Y(y), X(bed.widthCm), Y(y));
    }
  }
  doc.setDrawColor(31, 41, 55);
  doc.setLineWidth(0.5);
  doc.rect(X(0), Y(0), bed.widthCm * k, bed.heightCm * k);
  doc.setLineWidth(0.2);
  doc.rect(X(bed.marginCm), Y(bed.marginCm), (bed.widthCm - 2 * bed.marginCm) * k, (bed.heightCm - 2 * bed.marginCm) * k);

  if (o.showMature) {
    doc.setLineDashPattern([1.2, 0.8], 0);
    doc.setLineWidth(0.18);
    plants.forEach(p => {
      const d = matureDiameter(species[p.speciesIndex]);
      if (!d) return;
      doc.setFillColor(colors[p.speciesIndex]);
      doc.setDrawColor(55, 65, 81);
      opacity(0.22, 0.75);
      doc.circle(X(p.x), Y(p.y), (d / 2) * k, 'FD');
    });
    doc.setLineDashPattern([], 0);
    opacity(1);
  }

  if (o.showLinks) {
    doc.setDrawColor(55, 65, 81);
    doc.setLineWidth(0.15);
    for (const [a, b] of groupLinks(plants)) doc.line(X(plants[a].x), Y(plants[a].y), X(plants[b].x), Y(plants[b].y));
  }

  plants.forEach(p => {
    const s = species[p.speciesIndex];
    const r = (POT_DIAMETER_CM[s.potSize] / 2) * k;
    doc.setFillColor(colors[p.speciesIndex]);
    doc.setDrawColor(255, 255, 255);
    doc.setLineWidth(Math.max(0.15, r * 0.12));
    doc.circle(X(p.x), Y(p.y), r, 'FD');
    if (o.showNumbers) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(Math.max(3.5, r * 2 * 0.62 * 2.835));
      doc.setTextColor(textColorOn(colors[p.speciesIndex]));
      doc.text(String(p.speciesIndex + 1), X(p.x), Y(p.y), { align: 'center', baseline: 'middle' });
    } else {
      doc.setFillColor(17, 24, 39);
      doc.circle(X(p.x), Y(p.y), Math.max(0.35, r * 0.22), 'F');
    }
  });

  // Dimensions
  doc.setDrawColor(31, 41, 55);
  doc.setLineWidth(0.25);
  doc.setFont('helvetica', 'light');
  doc.setFontSize(9);
  doc.setTextColor(...TEXT);
  const dimTop = Y(0) - Math.max(6, overhang * k + 3);
  doc.line(X(0), dimTop, X(bed.widthCm), dimTop);
  doc.text(`${fmt(bed.widthCm / 100, 2)} m`, X(bed.widthCm), dimTop - 1.5, { align: 'right' });
  const dimRight = X(bed.widthCm) + Math.max(6, overhang * k + 3);
  doc.line(dimRight, Y(0), dimRight, Y(bed.heightCm));
  doc.text(`${fmt(bed.heightCm / 100, 2)} m`, dimRight + 1.5, Y(0) + 3);

  // Scale bar: 1 m (or 50 cm on very detailed scales)
  const barCm = scale <= 20 ? 50 : 100;
  const barY = Math.min(PLAN_Y + PLAN_H, Y(bed.heightCm) + Math.max(8, overhang * k + 6));
  doc.setLineWidth(0.4);
  doc.line(X(0), barY, X(barCm), barY);
  doc.setLineWidth(0.25);
  [0, barCm / 2, barCm].forEach(t => doc.line(X(t), barY - 1, X(t), barY + 1));
  doc.text(`${barCm === 100 ? '1 m' : '50 cm'}   ·   Scale 1:${scale} (A3)   ·   Grid ${bed.gridCm} cm, margin ${bed.marginCm} cm`, X(barCm) + 3, barY + 1);

  // ── Header ──
  if (logo) doc.addImage(logo.data, 'PNG', RIGHT - LOGO_W, LOGO_TOP, LOGO_W, LOGO_W / logo.ratio);
  doc.setFont('helvetica', 'light');
  doc.setFontSize(11);
  doc.setTextColor(...TEXT);
  const subtitle = [o.projectName?.trim(), 'Planting plan', `${fmt(o.areaM2)} m²`].filter(Boolean).join('  |  ');
  doc.text(subtitle, RIGHT, SUBTITLE_BASELINE, { align: 'right' });

  // ── Legend ──
  let y = PLAN_Y + 4;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(12);
  doc.text('Legend', PANEL_X, y);
  y += 6;

  const groups = ROLES.map(role => ({ role, members: species.map((s, i) => ({ s, i })).filter(({ s }) => s.role === role) }))
    .filter(g => g.members.length);
  const rows = species.length + groups.length;
  const legendSpace = FOOTER_BASELINE - 62 - y; // keep room for the summary and the symbol key
  const rowH = Math.min(5.6, Math.max(3.4, legendSpace / Math.max(rows, 1)));
  const nameSize = rowH >= 5 ? 9 : 7.5;
  const sym = Math.min(1.9, rowH * 0.36);

  for (const { role, members } of groups) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...MUTED);
    doc.text(role.toUpperCase(), PANEL_X, y + rowH * 0.55);
    y += rowH;
    for (const { s, i } of members) {
      const cy = y + rowH * 0.42;
      doc.setFillColor(colors[i]);
      doc.circle(PANEL_X + sym, cy, sym, 'F');
      if (o.showNumbers) {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(sym * 2.4 * 2.835 * 0.55);
        doc.setTextColor(textColorOn(colors[i]));
        doc.text(String(i + 1), PANEL_X + sym, cy, { align: 'center', baseline: 'middle' });
      } else {
        doc.setFillColor(17, 24, 39);
        doc.circle(PANEL_X + sym, cy, sym * 0.3, 'F');
      }
      const detail = `${counts[i]} × ${s.potSize}${role !== 'Free Floaters' ? ` · Ø ${Math.round(matureDiameter(s))} cm` : ''}`;
      doc.setFont('helvetica', 'light');
      doc.setFontSize(nameSize);
      doc.setTextColor(...TEXT);
      doc.text(detail, RIGHT, cy, { baseline: 'middle', align: 'right' });
      const nameX = PANEL_X + sym * 2 + 2.2;
      const nameW = RIGHT - doc.getTextWidth(detail) - 3 - nameX;
      doc.setFont('helvetica', 'lightitalic');
      const isInvasive = !!o.siteCountry && isInvasiveIn({ invasive_countries: s.invasiveCountries }, o.siteCountry);
      const markSize = Math.min(3, rowH * 0.6);
      const name = fit(doc, s.botanicalName, isInvasive ? nameW - markSize - 1.5 : nameW);
      doc.text(name, nameX, cy, { baseline: 'middle' });
      if (isInvasive) drawInvasiveMark(doc, nameX + doc.getTextWidth(name) + 1.2, cy - markSize * 0.5, markSize);
      y += rowH;
    }
    y += rowH * 0.3;
  }

  // ── Summary ──
  const total = counts.reduce((a, b) => a + b, 0);
  y = Math.max(y + 4, FOOTER_BASELINE - 52);
  doc.setDrawColor(210);
  doc.setLineWidth(0.2);
  doc.line(PANEL_X, y - 4, RIGHT, y - 4);
  doc.setFont('helvetica', 'light');
  doc.setFontSize(9);
  doc.setTextColor(...TEXT);
  [
    `Bed ${fmt(bed.widthCm / 100, 2)} × ${fmt(bed.heightCm / 100, 2)} m (${fmt(o.areaM2)} m²)`,
    `${total} plants · ${fmt(total / o.areaM2)} per m²`,
  ].forEach(line => { doc.text(line, PANEL_X, y); y += 4.6; });

  // ── Symbol key ──
  y += 3;
  const keyX = PANEL_X + 4;
  doc.setFillColor(150, 130, 190);
  doc.setDrawColor(55, 65, 81);
  doc.setLineDashPattern([1, 0.7], 0);
  doc.setLineWidth(0.18);
  opacity(0.25, 0.75);
  doc.circle(keyX, y + 1, 3.4, 'FD');
  doc.setLineDashPattern([], 0);
  opacity(1);
  doc.setFillColor(150, 130, 190);
  doc.circle(keyX, y + 1, 1.3, 'F');
  doc.setFillColor(17, 24, 39);
  doc.circle(keyX, y + 1, 0.35, 'F');
  doc.setFontSize(8);
  doc.text('Coloured circle: pot size · dashed circle: mature size', keyX + 6, y);
  doc.text('(from plants per m²)', keyX + 6, y + 3.6);
  y += 9;
  doc.setDrawColor(55, 65, 81);
  doc.setLineWidth(0.2);
  doc.line(keyX - 3.4, y, keyX + 3.4, y);
  doc.text('Line: plants of one group (same species)', keyX + 6, y + 1);
  if (o.siteCountry && species.some(s => isInvasiveIn({ invasive_countries: s.invasiveCountries }, o.siteCountry))) {
    y += 7;
    drawInvasiveKey(doc, keyX - 1.5, y + 1, o.siteCountry, 'en', 8);
  }

  // ── Footer ──
  doc.setFont('helvetica', 'light');
  doc.setFontSize(11);
  doc.setTextColor(...TEXT);
  doc.text('1', MARGIN, FOOTER_BASELINE);
  const markW = mark ? MARK_H * mark.ratio : 0;
  if (mark) doc.addImage(mark.data, 'PNG', RIGHT - markW, FOOTER_BASELINE - MARK_H + 0.35, markW, MARK_H);
  doc.setFontSize(8);
  doc.text(`© ${new Date().getFullYear()}`, RIGHT - markW - (mark ? 1.6 : 0), FOOTER_BASELINE, { align: 'right' });

  return doc;
}

export async function exportPlantingPlanPdf(o: PlantingPlanPdfOptions): Promise<void> {
  const doc = await createPlantingPlanPdf(o);
  const safe = (o.projectName || 'Planting').replace(/[^\p{L}\p{N}_-]+/gu, '_');
  const stamp = new Date().toISOString().slice(2, 10).replace(/-/g, '');
  doc.save(`${stamp}_Planting_plan_${safe}_${fmt(o.areaM2)}m2.pdf`);
}
