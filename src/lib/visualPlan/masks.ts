// Binary/greyscale mask helpers for the visual plan generator.
//
// A mask is a Uint8Array (one byte per pixel, 0 = empty, 255 = full) plus its
// width/height. Everything here runs in plain JS so it behaves the same in
// every browser (canvas `filter` is not available in all of them).

export interface Mask {
  data: Uint8Array;
  width: number;
  height: number;
}

export const createMask = (width: number, height: number): Mask => ({
  data: new Uint8Array(width * height),
  width,
  height,
});

/**
 * Turns a layer rendered on white into a mask: every pixel that is visibly
 * different from white counts as "ink". Light fills (pale green trees, light
 * blue lake) are kept thanks to the low threshold.
 */
export const maskFromImageData = (img: ImageData, threshold = 12): Mask => {
  const { width, height, data } = img;
  const mask = createMask(width, height);
  for (let i = 0, p = 0; p < mask.data.length; i += 4, p++) {
    const ink = 255 - Math.min(data[i], data[i + 1], data[i + 2]);
    mask.data[p] = ink > threshold ? 255 : 0;
  }
  return mask;
};

export const isEmpty = (mask: Mask): boolean => {
  const d = mask.data;
  for (let i = 0; i < d.length; i++) if (d[i]) return false;
  return true;
};

export const union = (target: Mask, src: Mask): void => {
  const t = target.data;
  const s = src.data;
  for (let i = 0; i < t.length; i++) if (s[i] > t[i]) t[i] = s[i];
};

/** Removes `cut` from `target` (target = target AND NOT cut). */
export const subtract = (target: Mask, cut: Mask): void => {
  const t = target.data;
  const c = cut.data;
  for (let i = 0; i < t.length; i++) if (c[i]) t[i] = Math.round(t[i] * (1 - c[i] / 255));
};

/** Separable box blur (one pass per axis). Returns a new mask. */
export const boxBlur = (mask: Mask, radius: number): Mask => {
  const r = Math.max(0, Math.round(radius));
  if (r === 0) return { ...mask, data: new Uint8Array(mask.data) };
  const { width: w, height: h } = mask;
  const tmp = new Uint8Array(w * h);
  const out = new Uint8Array(w * h);
  const win = 2 * r + 1;

  // Horizontal
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let sum = 0;
    for (let x = -r; x <= r; x++) sum += mask.data[row + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) {
      tmp[row + x] = Math.round(sum / win);
      const add = mask.data[row + Math.min(w - 1, x + r + 1)];
      const rem = mask.data[row + Math.max(0, x - r)];
      sum += add - rem;
    }
  }
  // Vertical
  for (let x = 0; x < w; x++) {
    let sum = 0;
    for (let y = -r; y <= r; y++) sum += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = Math.round(sum / win);
      const add = tmp[Math.min(h - 1, y + r + 1) * w + x];
      const rem = tmp[Math.max(0, y - r) * w + x];
      sum += add - rem;
    }
  }
  return { data: out, width: w, height: h };
};

const threshold = (mask: Mask, t: number): Mask => {
  const out = new Uint8Array(mask.data.length);
  for (let i = 0; i < out.length; i++) out[i] = mask.data[i] > t ? 255 : 0;
  return { data: out, width: mask.width, height: mask.height };
};

/** Grows the mask by roughly `radius` pixels. */
export const dilate = (mask: Mask, radius: number): Mask =>
  radius <= 0 ? mask : threshold(boxBlur(mask, radius), 0);

/** Shrinks the mask by roughly `radius` pixels. */
export const erode = (mask: Mask, radius: number): Mask =>
  radius <= 0 ? mask : threshold(boxBlur(mask, radius), 254);

/**
 * Morphological closing: bridges the gaps between hatch strokes/dots so a
 * hatch pattern becomes a solid area, while keeping its outer shape.
 */
export const close = (mask: Mask, radius: number): Mask => erode(dilate(mask, radius), radius);

/**
 * Fills shapes drawn as (dashed, thin) outlines. The outline is first grown
 * by `gap` pixels so dash gaps and diagonal 1-px steps close, then the
 * enclosed areas are filled and the result shrunk back.
 */
export const fillOutlines = (mask: Mask, gap: number): Mask => erode(fillHoles(dilate(mask, gap)), gap);

/**
 * Fills regions enclosed by the mask (holes = empty pixels that cannot be
 * reached from the image border). With `maxArea`, only holes up to that many
 * pixels are filled, e.g. small stepping stones drawn as outlines.
 */
export const fillHoles = (mask: Mask, maxArea = Infinity): Mask => {
  const { width: w, height: h } = mask;
  const src = mask.data;
  const out = new Uint8Array(src);
  // 0 = unvisited empty, 1 = reachable from border / processed
  const seen = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);

  const flood = (start: number, collect: number[] | null): number => {
    let sp = 0;
    let count = 0;
    stack[sp++] = start;
    seen[start] = 1;
    while (sp > 0) {
      const p = stack[--sp];
      count++;
      if (collect) collect.push(p);
      const x = p % w;
      const y = (p - x) / w;
      if (x > 0) { const q = p - 1; if (!seen[q] && !src[q]) { seen[q] = 1; stack[sp++] = q; } }
      if (x < w - 1) { const q = p + 1; if (!seen[q] && !src[q]) { seen[q] = 1; stack[sp++] = q; } }
      if (y > 0) { const q = p - w; if (!seen[q] && !src[q]) { seen[q] = 1; stack[sp++] = q; } }
      if (y < h - 1) { const q = p + w; if (!seen[q] && !src[q]) { seen[q] = 1; stack[sp++] = q; } }
    }
    return count;
  };

  // Mark everything connected to the border as outside.
  for (let x = 0; x < w; x++) {
    if (!src[x] && !seen[x]) flood(x, null);
    const b = (h - 1) * w + x;
    if (!src[b] && !seen[b]) flood(b, null);
  }
  for (let y = 0; y < h; y++) {
    const l = y * w;
    if (!src[l] && !seen[l]) flood(l, null);
    const r = y * w + w - 1;
    if (!src[r] && !seen[r]) flood(r, null);
  }

  // Remaining unvisited empty pixels are holes.
  for (let p = 0; p < w * h; p++) {
    if (src[p] || seen[p]) continue;
    if (maxArea === Infinity) {
      out[p] = 255;
      continue;
    }
    const pixels: number[] = [];
    const area = flood(p, pixels);
    if (area <= maxArea) for (const q of pixels) out[q] = 255;
  }
  return { data: out, width: w, height: h };
};

/** Bounding box of all non-empty pixels, or null when the mask is empty. */
export const bounds = (mask: Mask): { x: number; y: number; w: number; h: number } | null => {
  const { width: w, height: h, data } = mask;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      if (data[row + x]) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
};

/** Paints the mask into a canvas as alpha (black pixels, alpha = mask). */
export const maskToCanvas = (mask: Mask, color: [number, number, number] = [0, 0, 0]): HTMLCanvasElement => {
  const c = document.createElement('canvas');
  c.width = mask.width;
  c.height = mask.height;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(mask.width, mask.height);
  for (let i = 0, p = 0; p < mask.data.length; i += 4, p++) {
    img.data[i] = color[0];
    img.data[i + 1] = color[1];
    img.data[i + 2] = color[2];
    img.data[i + 3] = mask.data[p];
  }
  ctx.putImageData(img, 0, 0);
  return c;
};

/**
 * Labels the 4-connected regions of a mask. Label 0 = empty; sizes[label] is
 * the pixel count of each region.
 */
export const labelComponents = (mask: Mask): { labels: Int32Array; sizes: number[] } => {
  const { width: w, height: h, data } = mask;
  const labels = new Int32Array(w * h);
  const sizes = [0];
  const stack = new Int32Array(w * h);
  for (let start = 0; start < w * h; start++) {
    if (!data[start] || labels[start]) continue;
    const label = sizes.length;
    let count = 0;
    let sp = 0;
    stack[sp++] = start;
    labels[start] = label;
    while (sp > 0) {
      const p = stack[--sp];
      count++;
      const x = p % w;
      if (x > 0 && data[p - 1] && !labels[p - 1]) { labels[p - 1] = label; stack[sp++] = p - 1; }
      if (x < w - 1 && data[p + 1] && !labels[p + 1]) { labels[p + 1] = label; stack[sp++] = p + 1; }
      if (p >= w && data[p - w] && !labels[p - w]) { labels[p - w] = label; stack[sp++] = p - w; }
      if (p < w * (h - 1) && data[p + w] && !labels[p + w]) { labels[p + w] = label; stack[sp++] = p + w; }
    }
    sizes.push(count);
  }
  return { labels, sizes };
};

/**
 * The 4-connected region of the mask at (x, y), or – when that pixel is empty –
 * at the nearest set pixel within `search` pixels. Null if there is none.
 */
export const componentAt = (mask: Mask, x: number, y: number, search = 0): Mask | null => {
  const { width: w, height: h, data } = mask;
  const xi = Math.round(x);
  const yi = Math.round(y);
  let start = -1;
  for (let r = 0; r <= search && start < 0; r++) {
    for (let dy = -r; dy <= r && start < 0; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const px = xi + dx;
        const py = yi + dy;
        if (px < 0 || py < 0 || px >= w || py >= h || !data[py * w + px]) continue;
        start = py * w + px;
        break;
      }
    }
  }
  if (start < 0) return null;
  const out = createMask(w, h);
  const stack = new Int32Array(w * h);
  let sp = 0;
  stack[sp++] = start;
  out.data[start] = 255;
  while (sp > 0) {
    const p = stack[--sp];
    const px = p % w;
    if (px > 0 && data[p - 1] && !out.data[p - 1]) { out.data[p - 1] = 255; stack[sp++] = p - 1; }
    if (px < w - 1 && data[p + 1] && !out.data[p + 1]) { out.data[p + 1] = 255; stack[sp++] = p + 1; }
    if (p >= w && data[p - w] && !out.data[p - w]) { out.data[p - w] = 255; stack[sp++] = p - w; }
    if (p < w * (h - 1) && data[p + w] && !out.data[p + w]) { out.data[p + w] = 255; stack[sp++] = p + w; }
  }
  return out;
};

/** Nearest-neighbour resize of a mask to another resolution. */
export const resampleMask = (mask: Mask, width: number, height: number): Mask => {
  const out = createMask(width, height);
  const sx = mask.width / width;
  const sy = mask.height / height;
  for (let y = 0; y < height; y++) {
    const row = Math.min(mask.height - 1, Math.floor((y + 0.5) * sy)) * mask.width;
    for (let x = 0; x < width; x++) {
      out.data[y * width + x] = mask.data[row + Math.min(mask.width - 1, Math.floor((x + 0.5) * sx))];
    }
  }
  return out;
};
