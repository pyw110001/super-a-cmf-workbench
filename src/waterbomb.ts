import { RADIANS, maxFold, type Cell, type Point2, type Point3 } from "./design.ts";

export const FACES = [
  [0, 1, 2], [0, 2, 3], [0, 3, 4], [0, 4, 5], [0, 5, 6], [0, 6, 1],
] as const;
export const BOUNDARY = [[1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 1]] as const;
export const MOUNTAINS = [[0, 2], [0, 5]] as const;
export const VALLEYS = [[0, 1], [0, 3], [0, 4], [0, 6]] as const;
export const BASE_DEPTH = 3;

export function blankPoints(height: number, width: number): Point2[] {
  const a = height / 2;
  const b = width / 2;
  return [[0, 0], [a, b], [0, b], [-a, b], [-a, -b], [0, -b], [a, -b]];
}

/** The two mounting edges are parallel and at z = 0 and z = 2u. */
export function moduleVertices(height: number, width: number, fold: number): Point3[] {
  const a = height / 2;
  const b = width / 2;
  const half = fold * RADIANS / 2;
  const u = a * Math.cos(half);
  const w = a * Math.sin(half);
  const phi = 2 * Math.atan(w / b);
  const v = b * Math.cos(phi);
  const x = w - b * Math.sin(phi);
  // Rotate the crease sheet upright, then align both mounting edges to x = 0.
  return [
    [w, 0, u], [0, b, 2 * u], [x, v, u], [0, b, 0],
    [0, -b, 0], [x, -v, u], [0, -b, 2 * u],
  ];
}

export function cellVertices(cell: Cell, fold: number): Point3[] {
  const c = Math.cos(cell.settings.rotation * RADIANS);
  const s = Math.sin(cell.settings.rotation * RADIANS);
  return moduleVertices(cell.settings.height, cell.settings.width, fold).map(([x, y, z]) => [
    cell.center[0] + x * c - y * s, cell.center[1] + x * s + y * c, z,
  ]);
}

/** Conservative XY hull over the entire admissible branch. */
export function movementFootprint(cell: Cell): Point2[] {
  const a = cell.settings.height / 2;
  const b = cell.settings.width / 2;
  const right = a * Math.sin(maxFold(cell.settings) * RADIANS / 2);
  const w = Math.min(right, b * Math.sqrt(Math.sqrt(5) - 2));
  const left = w - b * Math.sin(2 * Math.atan(w / b));
  const c = Math.cos(cell.settings.rotation * RADIANS);
  const s = Math.sin(cell.settings.rotation * RADIANS);
  // The central vertex reaches right at y = 0. The mounting edges stay at x = 0.
  const corners = [[left, -b], [0, -b], [right, 0], [0, b], [left, b]];
  return corners.map(([x, y]) => [
    cell.center[0] + x * c - y * s, cell.center[1] + x * s + y * c,
  ]);
}
