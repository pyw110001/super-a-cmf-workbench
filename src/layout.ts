import { REGIONS, REGION_CODE, type Cell, type Design, type Point2, type Region, type SoleSettings } from "./design.ts";
import { movementFootprint } from "./waterbomb.ts";

export interface Layout {
  outline: Point2[];
  cells: Cell[];
  counts: Record<Region, number>;
  density: Record<Region, number>;
}

const OUTLINE_STATIONS: Point2[] = [
  [0, .02], [.025, -.17], [.09, -.28], [.18, -.40], [.29, -.38],
  [.41, -.39], [.53, -.405], [.65, -.46], [.76, -.50], [.86, -.47],
  [.935, -.37], [.98, -.22], [1, -.035], [.985, .17], [.947, .36],
  [.88, .465], [.80, .50], [.72, .45], [.63, .355], [.56, .304],
  [.48, .29], [.40, .282], [.32, .30], [.245, .335], [.153, .366],
  [.08, .301], [.024, .16],
];

function sampleOutline() {
  const count = OUTLINE_STATIONS.length;
  return OUTLINE_STATIONS.flatMap((point, i) => {
    const before = OUTLINE_STATIONS[(i + count - 1) % count];
    const after = OUTLINE_STATIONS[(i + 1) % count];
    const next = OUTLINE_STATIONS[(i + 2) % count];
    return Array.from({ length: 6 }, (_, step): Point2 => {
      const t = step / 6;
      const sample = (axis: 0 | 1) => {
        const a = before[axis], b = point[axis], c = after[axis], d = next[axis];
        return (2 * b + (c - a) * t +
          (2 * a - 5 * b + 4 * c - d) * t ** 2 +
          (3 * b - a - 3 * c + d) * t ** 3) / 2;
      };
      return [sample(0), sample(1)];
    });
  });
}

const samples = sampleOutline();
const minX = Math.min(...samples.map(p => p[0]));
const maxX = Math.max(...samples.map(p => p[0]));
const minY = Math.min(...samples.map(p => p[1]));
const maxY = Math.max(...samples.map(p => p[1]));

export function soleOutline(sole: SoleSettings): Point2[] {
  return samples.map(([x, y]) => [
    (x - minX) / (maxX - minX) * sole.length,
    ((y - minY) / (maxY - minY) - .5) * sole.width,
  ]);
}

export function classify(x: number, length: number): Region {
  if (x < length * .25) return "heel";
  return x < length * .60 ? "midfoot" : "forefoot";
}

function orientation(a: Point2, b: Point2, p: Point2) {
  return (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
}

function crosses(a: Point2, b: Point2, c: Point2, d: Point2) {
  return orientation(a, b, c) * orientation(a, b, d) < 0 &&
    orientation(c, d, a) * orientation(c, d, b) < 0;
}

function segmentDistanceSquared(p: Point2, a: Point2, b: Point2) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const t = Math.min(1, Math.max(0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) /
    (dx * dx + dy * dy || 1)));
  return (p[0] - a[0] - dx * t) ** 2 + (p[1] - a[1] - dy * t) ** 2;
}

function inside(p: Point2, outline: Point2[]) {
  let result = false;
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i], b = outline[(i + 1) % outline.length];
    if (segmentDistanceSquared(p, a, b) < 1e-12) return true;
    if ((a[1] > p[1]) !== (b[1] > p[1]) &&
        p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) {
      result = !result;
    }
  }
  return result;
}

export function fitsOutline(footprint: Point2[], outline: Point2[], margin: number) {
  if (!footprint.every(p => inside(p, outline))) return false;
  for (let i = 0; i < footprint.length; i++) {
    const a = footprint[i], b = footprint[(i + 1) % footprint.length];
    for (let j = 0; j < outline.length; j++) {
      const c = outline[j], d = outline[(j + 1) % outline.length];
      if (crosses(a, b, c, d)) return false;
      const gapSquared = Math.min(
        segmentDistanceSquared(a, c, d), segmentDistanceSquared(b, c, d),
        segmentDistanceSquared(c, a, b), segmentDistanceSquared(d, a, b),
      );
      if (gapSquared + 1e-9 < margin * margin) return false;
    }
  }
  return true;
}

function clipX(points: Point2[], x: number, direction: number): Point2[] {
  const result: Point2[] = [];
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    const keepA = (a[0] - x) * direction >= 0;
    const keepB = (b[0] - x) * direction >= 0;
    if (keepA) result.push(a);
    if (keepA !== keepB) result.push([x, a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0])]);
  }
  return result;
}

function area(points: Point2[]) {
  return Math.abs(points.reduce((sum, a, i) => {
    const b = points[(i + 1) % points.length];
    return sum + a[0] * b[1] - a[1] * b[0];
  }, 0)) / 2;
}

export function buildLayout(design: Design): Layout {
  const { length, width, margin } = design.sole;
  const outline = soleOutline(design.sole);
  const counts = { forefoot: 0, midfoot: 0, heel: 0 };
  const density = { ...counts };
  const cells: Cell[] = [];
  const segments: Record<Region, Point2> = {
    heel: [0, length * .25], midfoot: [length * .25, length * .60],
    forefoot: [length * .60, length],
  };

  for (const region of REGIONS) {
    const settings = design.regions[region];
    const [start, end] = segments[region];
    const rowLimit = Math.ceil(width / (2 * settings.pitchY)) + 1;
    const zoneCells: Cell[] = [];
    // The waist and heel share a different transverse origin from the forefoot.
    const rowOrigin = -width * (region === "forefoot" ? .06 : .12);
    for (let row = -rowLimit; row <= rowLimit; row++) {
      const y = rowOrigin + row * settings.pitchY;
      const offset = settings.pattern === "staggered" && Math.abs(row % 2) === 1 ? settings.pitchX / 2 : 0;
      for (let x = settings.pitchX / 2 + offset; x < length; x += settings.pitchX) {
        if (classify(x, length) !== region) continue;
        const cell: Cell = { id: "", region, center: [x, y], settings };
        if (fitsOutline(movementFootprint(cell), outline, margin)) zoneCells.push(cell);
      }
    }

    zoneCells.sort((a, b) => a.center[0] - b.center[0] || a.center[1] - b.center[1]);
    counts[region] = zoneCells.length;
    density[region] = counts[region] * 10_000 / area(clipX(clipX(outline, start, 1), end, -1));
    zoneCells.forEach((cell, index) => {
      cells.push({ ...cell, id: REGION_CODE[region] + "-" + String(index + 1).padStart(2, "0") });
    });
  }

  return { outline, cells, counts, density };
}
