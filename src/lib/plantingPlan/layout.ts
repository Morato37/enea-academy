import { density } from './species';
import {
  bedSize,
  diameterFromDensity,
  FREE_FLOATER_DIAMETER_CM,
  GRID_CM,
  LARGE_GRASS_DIAMETER_CM,
  LARGE_GRASS_SPACING_CM,
  MARGIN_CM,
  MIN_CENTER_DISTANCE_CM,
  POT_DIAMETER_CM,
} from './sizes';
import type { Bed, PlacedPlant, PlanSpecies, PlantingLayout, SpacingConflict } from './types';

/**
 * Places the plants of a perennial planting plan in a rectangular bed.
 *
 * Order (as in the planting scheme brief):
 *  1. Structural plants, spread over the whole bed, each on its own.
 *  2. Companions in drifts (groups of the same species).
 *  3. Ground covers fill the rest of the bed as a matrix, also in drifts per species.
 *  4. Free floaters go into the remaining gaps.
 * The positions are then relaxed so neighbours keep their distance, and snapped to the 10 cm grid.
 *
 * Spacing between two plants A and B (centre to centre):
 *   max(20 cm, k × (spread A + spread B) / 2)
 * with k = 0.85, or less for ground covers, which may overlap more. The spread is the mature diameter;
 * grasses wider than 50 cm count as large grasses and need about 1 m² each.
 * Free floaters only need room for their dot.
 *
 * The result is deterministic for a given seed.
 */

const OVERLAP = { normal: 0.85, oneGroundCover: 0.78, groundCover: 0.7 };
/** Free floater to free floater: keep them scattered rather than in clumps. */
const FREE_FLOATER_GAP_CM = 50;
/** Companions are grouped in drifts of about this many plants, ground covers in larger drifts. */
const COMPANION_DRIFT = 9;
const GROUND_COVER_DRIFT = 15;
/** Target spacing while spreading out: the full mature size (undoing the allowed overlap where there is room). */
const SPREAD_OUT = 1 / OVERLAP.normal;
/** Allowed shortfall before two plants count as a spacing conflict (grid snapping moves plants up to ~7 cm). */
const CONFLICT_TOLERANCE = 0.85;

interface Item {
  species: number;
  role: PlanSpecies['role'];
  /** Spacing diameter in cm. */
  spread: number;
  pot: number;
  x: number;
  y: number;
  /** Drift (group) the plant belongs to; -1 for structural plants and free floaters. */
  drift: number;
  mobility: number;
  /** Keeps the plant inside the planting area; structural plants stay a little away from the edge. */
  clampX: (v: number) => number;
  clampY: (v: number) => number;
}

/** Small deterministic random generator (mulberry32). */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Mature diameter that is drawn for a species (free floaters get none). */
export function matureDiameter(s: PlanSpecies): number {
  return s.role === 'Free Floaters' ? 0 : diameterFromDensity(density(s));
}

/** Diameter used for spacing: large grasses need about one square metre each. */
export function spacingDiameter(s: PlanSpecies): number {
  if (s.role === 'Free Floaters') return FREE_FLOATER_DIAMETER_CM;
  const d = diameterFromDensity(density(s));
  return s.kind === 'grass' && d >= LARGE_GRASS_DIAMETER_CM ? Math.max(d, LARGE_GRASS_SPACING_CM) : d;
}

function required(a: Pick<Item, 'role' | 'spread' | 'pot'>, b: Pick<Item, 'role' | 'spread' | 'pot'>): number {
  const ffA = a.role === 'Free Floaters';
  const ffB = b.role === 'Free Floaters';
  if (ffA && ffB) return FREE_FLOATER_GAP_CM;
  if (ffA || ffB) {
    // A free floater may sit at the edge of a neighbour's mature spread.
    const other = ffA ? b : a;
    return Math.max(MIN_CENTER_DISTANCE_CM, other.spread * 0.4);
  }
  const gcA = a.role === 'Ground Cover';
  const gcB = b.role === 'Ground Cover';
  const k = gcA && gcB ? OVERLAP.groundCover : gcA || gcB ? OVERLAP.oneGroundCover : OVERLAP.normal;
  return Math.max(MIN_CENTER_DISTANCE_CM, (k * (a.spread + b.spread)) / 2);
}

export function makeBed(areaM2: number): Bed {
  const { widthCm, heightCm } = bedSize(areaM2);
  return { areaM2, widthCm, heightCm, marginCm: MARGIN_CM, gridCm: GRID_CM };
}

export function generateLayout(species: PlanSpecies[], counts: number[], areaM2: number, seed: number): PlantingLayout {
  const bed = makeBed(areaM2);
  const rnd = random(seed);
  const x0 = bed.marginCm;
  const y0 = bed.marginCm;
  const x1 = bed.widthCm - bed.marginCm;
  const y1 = bed.heightCm - bed.marginCm;
  const clampX = (v: number) => Math.min(x1, Math.max(x0, v));
  const clampY = (v: number) => Math.min(y1, Math.max(y0, v));
  const insetClamp = (inset: number) => {
    const ix = Math.min(inset, (x1 - x0) / 3);
    const iy = Math.min(inset, (y1 - y0) / 3);
    return {
      clampX: (v: number) => Math.min(x1 - ix, Math.max(x0 + ix, v)),
      clampY: (v: number) => Math.min(y1 - iy, Math.max(y0 + iy, v)),
    };
  };

  const items: Item[] = [];
  const make = (si: number, drift: number): Item => {
    const s = species[si];
    const spread = spacingDiameter(s);
    return {
      species: si,
      role: s.role,
      spread,
      pot: POT_DIAMETER_CM[s.potSize],
      x: 0,
      y: 0,
      drift,
      mobility: s.role === 'Structural' ? 0.35 : 1,
      ...(s.role === 'Structural' ? insetClamp(spread / 4) : { clampX, clampY }),
    };
  };

  /** Best-candidate sampling: of several random points, take the one with the most room. */
  const bestCandidate = (item: Item, placed: Item[], tries: number, inset = 0, edgeRoom = 0) => {
    let best = { x: (x0 + x1) / 2, y: (y0 + y1) / 2, score: -Infinity };
    const ix = Math.min(inset, (x1 - x0) / 3);
    const iy = Math.min(inset, (y1 - y0) / 3);
    for (let t = 0; t < tries; t++) {
      const x = x0 + ix + rnd() * (x1 - x0 - 2 * ix);
      const y = y0 + iy + rnd() * (y1 - y0 - 2 * iy);
      // Optionally keep away from the edge: the edge counts like a neighbour that needs edgeRoom.
      let score = edgeRoom > 0 ? (Math.min(x - x0, x1 - x, y - y0, y1 - y) + edgeRoom / 2) / edgeRoom : Infinity;
      for (const p of placed) {
        const d = Math.hypot(p.x - x, p.y - y) / required(item, p);
        if (d < score) score = d;
      }
      if (score > best.score) best = { x, y, score };
    }
    item.x = best.x;
    item.y = best.y;
  };

  // 1. Structural plants: spread individually, kept a little away from the edge.
  const structural: Item[] = [];
  species.forEach((s, si) => {
    if (s.role !== 'Structural') return;
    for (let n = 0; n < counts[si]; n++) structural.push(make(si, -1));
  });
  structural.sort((a, b) => b.spread - a.spread);
  for (const it of structural) {
    bestCandidate(it, items, 40, it.spread / 4);
    items.push(it);
  }

  // 2.+3. Matrix positions for companions and ground covers, spread evenly around the structural plants.
  const matrixSpecies = species
    .map((s, si) => ({ s, si }))
    .filter(({ s, si }) => (s.role === 'Companion' || s.role === 'Ground Cover') && counts[si] > 0);
  const matrixCount = matrixSpecies.reduce((sum, { si }) => sum + counts[si], 0);
  if (matrixCount > 0) {
    const avgSpread = matrixSpecies.reduce((sum, { s, si }) => sum + spacingDiameter(s) * counts[si], 0) / matrixCount;
    const generic = { role: 'Companion' as const, spread: avgSpread, pot: 11 };
    const positions: { x: number; y: number }[] = [];
    const placedForSampling: Item[] = [...items];
    for (let n = 0; n < matrixCount; n++) {
      const probe = { ...make(matrixSpecies[0].si, -1), ...generic };
      bestCandidate(probe, placedForSampling, 24);
      positions.push({ x: probe.x, y: probe.y });
      placedForSampling.push(probe);
    }

    // Assign positions to species in drifts: companions first, ground covers take the rest.
    const free = new Set(positions.map((_, i) => i));
    let driftId = 0;
    const assign = (role: 'Companion' | 'Ground Cover', driftSize: number) => {
      const drifts: { si: number; capacity: number; seed: { x: number; y: number }; id: number }[] = [];
      for (const { s, si } of matrixSpecies) {
        if (s.role !== role) continue;
        const n = Math.max(1, Math.ceil(counts[si] / driftSize));
        for (let k = 0; k < n; k++) {
          const capacity = Math.floor(counts[si] / n) + (k < counts[si] % n ? 1 : 0);
          if (capacity > 0) drifts.push({ si, capacity, seed: { x: 0, y: 0 }, id: driftId++ });
        }
      }
      if (!drifts.length) return;
      // Drift centres: farthest-point picks among the free positions.
      const seeds: { x: number; y: number }[] = [];
      for (const d of drifts) {
        let bestIdx = -1;
        let bestDist = -1;
        for (const i of free) {
          const p = positions[i];
          let near = seeds.length ? Infinity : rnd();
          for (const q of seeds) near = Math.min(near, Math.hypot(p.x - q.x, p.y - q.y));
          if (near > bestDist) {
            bestDist = near;
            bestIdx = i;
          }
        }
        if (bestIdx < 0) break;
        d.seed = positions[bestIdx];
        seeds.push(d.seed);
      }
      // Greedy assignment by distance to the drift centre, respecting each drift's size.
      const pairs: { dist: number; d: number; i: number }[] = [];
      drifts.forEach((d, di) => {
        for (const i of free) pairs.push({ dist: Math.hypot(positions[i].x - d.seed.x, positions[i].y - d.seed.y), d: di, i });
      });
      pairs.sort((a, b) => a.dist - b.dist);
      const left = drifts.map(d => d.capacity);
      for (const { d, i } of pairs) {
        if (left[d] === 0 || !free.has(i)) continue;
        free.delete(i);
        left[d]--;
        const it = make(drifts[d].si, drifts[d].id);
        it.x = positions[i].x;
        it.y = positions[i].y;
        items.push(it);
      }
    };
    assign('Companion', COMPANION_DRIFT);
    assign('Ground Cover', GROUND_COVER_DRIFT);
  }

  // Relax: push apart neighbours that are too close, keep drifts loosely together, stay inside the planting area.
  // Then spread out to the full mature size where there is room (fills gaps between drifts), and finish
  // without cohesion so the spacing rules win over grouping.
  const core = items.filter(it => it.role !== 'Free Floaters');
  relax(core, 100, true);
  relax(core, 60, false, false, SPREAD_OUT);
  relax(core, 40, false);

  // 4. Free floaters into the gaps.
  const floaters: Item[] = [];
  species.forEach((s, si) => {
    if (s.role !== 'Free Floaters') return;
    for (let n = 0; n < counts[si]; n++) floaters.push(make(si, -1));
  });
  for (const it of floaters) {
    bestCandidate(it, items, 60, 0, FREE_FLOATER_GAP_CM);
    items.push(it);
  }
  if (floaters.length) relax(items, 40, false, true);

  snapToGrid(items, bed, clampX, clampY);

  const plants: PlacedPlant[] = items.map(it => ({ speciesIndex: it.species, x: it.x, y: it.y }));
  return { bed, plants, conflicts: findConflicts(species, plants) };
}

/** Iteratively moves plants apart until they keep their spacing (or the iterations run out). */
function relax(items: Item[], iterations: number, cohesion: boolean, onlyFreeFloaters = false, stretch = 1) {
  if (items.length < 2) return;
  const maxSpread = items.reduce((m, it) => Math.max(m, it.spread), 0);
  const cell = Math.max(MIN_CENTER_DISTANCE_CM, maxSpread * stretch);
  for (let iter = 0; iter < iterations; iter++) {
    const grid = new Map<string, number[]>();
    items.forEach((it, i) => {
      const key = `${Math.floor(it.x / cell)},${Math.floor(it.y / cell)}`;
      const list = grid.get(key);
      if (list) list.push(i);
      else grid.set(key, [i]);
    });
    const dx = new Float64Array(items.length);
    const dy = new Float64Array(items.length);
    let moved = 0;
    items.forEach((a, i) => {
      const cx = Math.floor(a.x / cell);
      const cy = Math.floor(a.y / cell);
      for (let gx = cx - 1; gx <= cx + 1; gx++) {
        for (let gy = cy - 1; gy <= cy + 1; gy++) {
          for (const j of grid.get(`${gx},${gy}`) || []) {
            if (j <= i) continue;
            const b = items[j];
            const req = required(a, b) * stretch;
            let ex = b.x - a.x;
            let ey = b.y - a.y;
            let d = Math.hypot(ex, ey);
            if (d >= req) continue;
            if (d < 0.01) {
              // Identical positions: separate in a fixed direction derived from the indices.
              const angle = ((i * 7919 + j * 104729) % 360) * (Math.PI / 180);
              ex = Math.cos(angle);
              ey = Math.sin(angle);
              d = 0.01;
            }
            const ma = onlyFreeFloaters && a.role !== 'Free Floaters' ? 0 : a.mobility;
            const mb = onlyFreeFloaters && b.role !== 'Free Floaters' ? 0 : b.mobility;
            if (ma + mb === 0) continue;
            const push = (req - d) / d / (ma + mb);
            dx[i] -= ex * push * ma;
            dy[i] -= ey * push * ma;
            dx[j] += ex * push * mb;
            dy[j] += ey * push * mb;
            moved++;
          }
        }
      }
    });
    if (cohesion) {
      // Pull plants gently towards the centre of their drift so groups stay together.
      const centres = new Map<number, { x: number; y: number; n: number }>();
      for (const it of items) {
        if (it.drift < 0) continue;
        const c = centres.get(it.drift) || { x: 0, y: 0, n: 0 };
        c.x += it.x;
        c.y += it.y;
        c.n++;
        centres.set(it.drift, c);
      }
      items.forEach((it, i) => {
        const c = it.drift >= 0 ? centres.get(it.drift) : undefined;
        if (!c || c.n < 2) return;
        dx[i] += (c.x / c.n - it.x) * 0.006;
        dy[i] += (c.y / c.n - it.y) * 0.006;
      });
    }
    items.forEach((it, i) => {
      it.x = it.clampX(it.x + dx[i] * 0.9);
      it.y = it.clampY(it.y + dy[i] * 0.9);
    });
    if (moved === 0 && !cohesion) break;
  }
}

/** Moves every plant onto the 10 cm grid, choosing among nearby grid points the one with the most room. */
function snapToGrid(items: Item[], bed: Bed, clampX: (v: number) => number, clampY: (v: number) => number) {
  const g = bed.gridCm;
  const snap = (v: number) => Math.round(v / g) * g;
  const placed: Item[] = [];
  // Largest plants first: they are the hardest to move.
  const order = items.map((_, i) => i).sort((a, b) => items[b].spread - items[a].spread);
  for (const i of order) {
    const it = items[i];
    const bx = snap(it.x);
    const by = snap(it.y);
    let best = { x: clampX(bx), y: clampY(by), score: -Infinity };
    for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) {
        const x = clampX(bx + ox * g);
        const y = clampY(by + oy * g);
        let room = Infinity;
        for (const p of placed) room = Math.min(room, Math.hypot(p.x - x, p.y - y) / required(it, p));
        // Prefer staying close to the relaxed position when there is enough room anyway.
        const score = Math.min(room, 1) - Math.hypot(x - it.x, y - it.y) / (g * 20);
        if (score > best.score) best = { x, y, score };
      }
    }
    it.x = best.x;
    it.y = best.y;
    placed.push(it);
  }
}

/** Pairs of plants that sit clearly closer together than the spacing rules allow. */
export function findConflicts(species: PlanSpecies[], plants: PlacedPlant[]): SpacingConflict[] {
  const items = plants.map(p => {
    const s = species[p.speciesIndex];
    return { role: s.role, spread: spacingDiameter(s), pot: POT_DIAMETER_CM[s.potSize], x: p.x, y: p.y };
  });
  const out: SpacingConflict[] = [];
  for (let a = 0; a < items.length; a++) {
    for (let b = a + 1; b < items.length; b++) {
      const d = Math.hypot(items[a].x - items[b].x, items[a].y - items[b].y);
      const req = required(items[a], items[b]);
      if (d < MIN_CENTER_DISTANCE_CM - 0.01 || d < req * CONFLICT_TOLERANCE) out.push({ a, b });
    }
  }
  return out;
}

/** Lines that connect the plants of each species (minimum spanning tree), as in the planting scheme. */
export function speciesLinks(plants: PlacedPlant[], species: PlanSpecies[]): [number, number][] {
  const bySpecies = new Map<number, number[]>();
  plants.forEach((p, i) => {
    // Free floaters are scattered on purpose and are not connected (as in the planting scheme).
    if (species[p.speciesIndex]?.role === 'Free Floaters') return;
    const list = bySpecies.get(p.speciesIndex);
    if (list) list.push(i);
    else bySpecies.set(p.speciesIndex, [i]);
  });
  const links: [number, number][] = [];
  for (const members of bySpecies.values()) {
    if (members.length < 2) continue;
    const dist = new Map<number, { d: number; from: number }>();
    for (const m of members.slice(1)) {
      dist.set(m, { d: Math.hypot(plants[m].x - plants[members[0]].x, plants[m].y - plants[members[0]].y), from: members[0] });
    }
    while (dist.size) {
      let next = -1;
      let best = Infinity;
      for (const [m, v] of dist) if (v.d < best) { best = v.d; next = m; }
      const { from } = dist.get(next)!;
      dist.delete(next);
      links.push([from, next]);
      for (const [m, v] of dist) {
        const d = Math.hypot(plants[m].x - plants[next].x, plants[m].y - plants[next].y);
        if (d < v.d) dist.set(m, { d, from: next });
      }
    }
  }
  return links;
}
