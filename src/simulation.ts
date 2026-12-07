import { Box3, Vector3 } from "three";
import { ExtendedTriangle } from "three-mesh-bvh";
import { cellHeight, clamp, foldAtHeight, maxFold, type Cell, type Point3 } from "./design.ts";
import { cellVertices, FACES, movementFootprint } from "./waterbomb.ts";

export interface CellPose {
  cell: Cell;
  vertices: Point3[];
  fold: number;
  height: number;
  engaged: boolean;
}

export interface MotionReport {
  initialHeight: number;
  maxStroke: number;
  limit: {
    kind: "empty" | "fold" | "contact" | "initial";
    at: number;
    cellIds: string[];
  };
}

export function initialHeight(cells: Cell[]) {
  return cells.reduce((height, cell) => Math.max(height, cellHeight(cell.settings.height, cell.settings.fold)), 0);
}

export function poseCells(cells: Cell[], displacement: number, platenStart = initialHeight(cells)): CellPose[] {
  const platen = platenStart - displacement;
  return cells.map(cell => {
    const { height, fold } = cell.settings;
    const startHeight = cellHeight(height, fold);
    const engaged = platen <= startHeight + 1e-8;
    const resultingFold = platen < startHeight - 1e-8
      ? clamp(foldAtHeight(height, platen), fold, maxFold(cell.settings))
      : fold;
    return {
      cell, vertices: cellVertices(cell, resultingFold), fold: resultingFold,
      height: cellHeight(height, resultingFold), engaged,
    };
  });
}

function vector([x, y, z]: Point3) {
  return new Vector3(x, y, z);
}

function possiblePairs(cells: Cell[]) {
  const swept = cells.map(cell => new Box3().setFromPoints(
    movementFootprint(cell).map(([x, y]) => new Vector3(x, y, 0)),
  ));
  const pairs: [number, number][] = [];
  for (let a = 0; a < swept.length; a++) {
    for (let b = a + 1; b < swept.length; b++) {
      if (swept[a].intersectsBox(swept[b])) pairs.push([a, b]);
    }
  }
  return pairs;
}

function contacting(poses: CellPose[], pairs: [number, number][]) {
  const points = poses.map(pose => pose.vertices.map(vector));
  const bounds = points.map(vertices => new Box3().setFromPoints(vertices).expandByScalar(1e-7));
  const triangles = new Map<number, ExtendedTriangle[]>();
  const surface = (index: number) => {
    const cached = triangles.get(index);
    if (cached) return cached;
    const data = FACES.map(([a, b, c]) => new ExtendedTriangle(points[index][a], points[index][b], points[index][c]));
    triangles.set(index, data);
    return data;
  };
  const hits = new Set<string>();
  for (const [a, b] of pairs) {
    if (!bounds[a].intersectsBox(bounds[b])) continue;
    if (surface(a).some(x => surface(b).some(y => x.intersectsTriangle(y)))) {
      hits.add(poses[a].cell.id);
      hits.add(poses[b].cell.id);
    }
  }
  return [...hits];
}

export function analyzeMotion(cells: Cell[]): MotionReport {
  if (cells.length === 0) {
    return { initialHeight: 0, maxStroke: 0, limit: { kind: "empty", at: 0, cellIds: [] } };
  }

  const home = initialHeight(cells);
  const stops = cells.map(cell => cellHeight(cell.settings.height, maxFold(cell.settings)));
  const maxStop = Math.max(...stops);
  const foldStroke = Math.max(0, home - maxStop);
  const foldLimit: MotionReport = {
    initialHeight: home, maxStroke: foldStroke,
    limit: { kind: "fold", at: foldStroke, cellIds: cells.filter((_, i) => Math.abs(stops[i] - maxStop) < 1e-6).map(c => c.id) },
  };
  const pairs = possiblePairs(cells);
  if (!pairs.length) return foldLimit;

  const at = (d: number) => contacting(poseCells(cells, d, home), pairs);
  const existing = at(0);
  if (existing.length) {
    return { initialHeight: home, maxStroke: 0, limit: { kind: "initial", at: 0, cellIds: existing } };
  }

  let last = 0;
  while (last < foldStroke) {
    const next = Math.min(last + .25, foldStroke);
    let hits = at(next);
    if (hits.length) {
      let low = last;
      let high = next;
      // Retain the last clear pose and the first checked intersecting pose separately.
      while (high - low > .005) {
        const mid = (low + high) / 2;
        const middleHits = at(mid);
        if (middleHits.length) {
          high = mid;
          hits = middleHits;
        } else {
          low = mid;
        }
      }
      return { initialHeight: home, maxStroke: low, limit: { kind: "contact", at: high, cellIds: hits } };
    }
    last = next;
  }
  return foldLimit;
}
