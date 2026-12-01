import type { jsPDF } from 'jspdf';
import { invasiveLabel } from './invasive';

/** Red warning triangle with a white "!" (top-left corner at x, y; size in mm). */
export function drawInvasiveMark(doc: jsPDF, x: number, y: number, size: number) {
  doc.setFillColor(200, 30, 30);
  doc.triangle(x + size / 2, y, x + size, y + size * 0.9, x, y + size * 0.9, 'F');
  doc.setDrawColor(255, 255, 255);
  doc.setLineWidth(size * 0.11);
  doc.line(x + size / 2, y + size * 0.3, x + size / 2, y + size * 0.6);
  doc.setFillColor(255, 255, 255);
  doc.circle(x + size / 2, y + size * 0.73, size * 0.06, 'F');
}

/** The mark followed by "Invasive in Switzerland" as a key line (baseline at y). Returns its width. */
export function drawInvasiveKey(
  doc: jsPDF, x: number, y: number, country: string, language: 'de' | 'en', fontSize = 8,
): number {
  const size = fontSize * 0.42;
  drawInvasiveMark(doc, x, y - size * 0.85, size);
  doc.setFont('helvetica', 'light');
  doc.setFontSize(fontSize);
  doc.setTextColor(180, 25, 25);
  const label = invasiveLabel(country, language);
  doc.text(label, x + size + 1.4, y);
  return size + 1.4 + doc.getTextWidth(label);
}
