// Finds individual tree/shrub crowns (circles) in a filled area mask.
//
// Trees are drawn as circles (often overlapping, e.g. rows of neighbour
// trees). A distance transform of the filled area peaks at every circle
// centre with the circle's radius as value, so picking the peaks from the
// largest down – and skipping peaks that lie inside a crown already found –
// separates even overlapping crowns.

import type { Mask } from './masks';

export interface Crown {
  x: number;
  y: number;
  r: number;
}

const DIAG = Math.SQRT2;

/** Two-pass chamfer distance (pixels) from every inside pixel to the outside. */
const distanceTransform = (mask: Mask): Float32Array => {
  const { width: w, height: h, data } = mask;
  const big = w + h;
  const d = new Float32Array(w * h);
  for (let i = 0; i < d.length; i++) d[i] = data[i] > 127 ? big : 0;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (d[i] === 0) continue;
      let v = d[i];
      if (x > 0) v = Math.min(v, d[i - 1] + 1); else v = Math.min(v, 1);
      if (y > 0) {
        v = Math.min(v, d[i - w] + 1);
        if (x > 0) v = Math.min(v, d[i - w - 1] + DIAG);
        if (x < w - 1) v = Math.min(v, d[i - w + 1] + DIAG);
      } else {
        v = Math.min(v, 1);
      }
      d[i] = v;
    }
  }
  for (let y = h - 1; y >= 0; y--) {
    for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x;
      if (d[i] === 0) continue;
      let v = d[i];
      if (x < w - 1) v = Math.min(v, d[i + 1] + 1); else v = Math.min(v, 1);
      if (y < h - 1) {
        v = Math.min(v, d[i + w] + 1);
        if (x < w - 1) v = Math.min(v, d[i + w + 1] + DIAG);
        if (x > 0) v = Math.min(v, d[i + w - 1] + DIAG);
      } else {
        v = Math.min(v, 1);
      }
      d[i] = v;
    }
  }
  return d;
};

/**
 * @param minRadius smallest crown radius in pixels (smaller blobs are ignored)
 */
export const findCrowns = (mask: Mask, minRadius: number): Crown[] => {
  const { width: w, height: h } = mask;
  const d = distanceTransform(mask);

  // Local maxima above the minimum radius.
  const peaks: number[] = [];
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const v = d[i];
      if (v < minRadius) continue;
      if (
        v >= d[i - 1] && v >= d[i + 1] && v >= d[i - w] && v >= d[i + w]
        && v >= d[i - w - 1] && v >= d[i - w + 1] && v >= d[i + w - 1] && v >= d[i + w + 1]
      ) peaks.push(i);
    }
  }
  peaks.sort((a, b) => d[b] - d[a]);

  const crowns: Crown[] = [];
  for (const i of peaks) {
    const x = i % w;
    const y = (i - x) / w;
    const r = d[i];
    // A peak inside a crown found before belongs to that crown (plateaus,
    // ellipses, the lens where two circles overlap).
    const inside = crowns.some(c => (c.x - x) ** 2 + (c.y - y) ** 2 < (c.r * 0.85) ** 2);
    if (!inside) crowns.push({ x, y, r });
  }
  return crowns;
};
