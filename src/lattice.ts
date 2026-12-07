import { RADIANS, clamp, type Point2, type Point3 } from "./design.ts";
import { foldParameter, type ConnectedDesign } from "./connectedDesign.ts";

export type Triangle = readonly [number, number, number];
export type Edge = readonly [number, number];

interface Node {
  col: number;
  row: number;
  kind: "center" | "seam";
}

interface SourceFace {
  vertices: Triangle;
  cell: number;
}

export interface Lattice {
  halfSteps: number[];
  anchorColumn: number;
  b: number;
  center: Point2;
  rotation: number;
  nodes: Node[];
  faces: SourceFace[];
  centers: number[];
}

const even = (n: number) => n % 2 === 0;

export function makeLattice(design: ConnectedDesign, inset: Point2[]): Lattice {
  const a = design.unitLength / 2;
  const b = design.unitWidth / 2;
  const w = foldParameter(design);
  const center: Point2 = [design.sole.length / 2, 0];
  const rotation = design.rotation * RADIANS;
  const c = Math.cos(rotation), s = Math.sin(rotation);
  const uv = inset.map(([x, y]): Point2 => [(x - center[0]) * c + y * s, y * c - (x - center[0]) * s]);
  const uMin = Math.min(...uv.map(p => p[0]));
  const uMax = Math.max(...uv.map(p => p[0]));
  const vMin = Math.min(...uv.map(p => p[1]));
  const vMax = Math.max(...uv.map(p => p[1]));
  const halfPitch = Math.sqrt(a * a - w * w);
  const transition = 2 * halfPitch * c;
  const { length } = design.sole;
  const { heel, midfoot, forefoot } = design.density;
  const scaleAt = (x: number) => {
    const along = center[0] + x * c;
    const blend = (threshold: number) => clamp((along - threshold * length) / transition + .5, 0, 1);
    return 1 - (heel + (midfoot - heel) * blend(.25) + (forefoot - midfoot) * blend(.60)) / 100;
  };

  const steps = (sign: number, reach: number) => {
    const widths: number[] = [];
    for (let x = 0; Math.abs(x) < reach + 2 * halfPitch;) {
      const ai = a * scaleAt(x + sign * halfPitch / 2);
      widths.push(ai);
      x += sign * Math.sqrt(ai * ai - w * w);
    }
    return widths;
  };

  const left = steps(-1, Math.max(0, -uMin));
  const halfSteps = [...left.reverse(), ...steps(1, Math.max(0, uMax))];
  const anchorColumn = left.length;
  const rowPitch = b * (1 + Math.cos(2 * Math.atan(w / b)));
  const nodes: Node[] = [];
  const faces: SourceFace[] = [];
  const centers: number[] = [];
  const ids = new Map<string, number>();
  function node(kind: Node["kind"], col: number, row: number) {
    const key = kind + "/" + col + "/" + row;
    const existing = ids.get(key);
    if (existing !== undefined) return existing;
    ids.set(key, nodes.length);
    nodes.push({ kind, col, row });
    return nodes.length - 1;
  }

  for (let j = Math.floor(vMin / rowPitch) - 1; j <= Math.ceil(vMax / rowPitch) + 1; j++) {
    for (let i = 1; i < halfSteps.length; i++) {
      if (!even(i - anchorColumn - j)) continue;
      const d = node("center", i, j);
      const ring = [
        node("seam", i + 1, j + 1), node("seam", i, j + 1), node("seam", i - 1, j + 1),
        node("seam", i - 1, j), node("seam", i, j), node("seam", i + 1, j),
      ];
      const cell = centers.length;
      centers.push(d);
      ring.forEach((n, k) => faces.push({ vertices: [d, n, ring[(k + 1) % ring.length]], cell }));
    }
  }
  return { halfSteps, anchorColumn, b, center, rotation, nodes, faces, centers };
}

export function latticePose(lattice: Lattice, w: number): Point3[] {
  const { halfSteps, anchorColumn, b, center, rotation } = lattice;
  const x = [0];
  for (const a of halfSteps) x.push(x[x.length - 1] + Math.sqrt(a * a - w * w));
  const x0 = x[anchorColumn];
  const phi = 2 * Math.atan(w / b);
  const midY = b * Math.cos(phi);
  const midZ = b * Math.sin(phi);
  const dy = b + midY;
  const height = w + midZ;
  const c = Math.cos(rotation), s = Math.sin(rotation);

  return lattice.nodes.map(({ col, row, kind }) => {
    const below = kind === "seam" ? row - 1 : row;
    const mirror = even(below) ? 1 : -1;
    const zBase = mirror === 1 ? 0 : height;
    const centerAbove = even(col - anchorColumn - below);
    const u = x[col] - x0;
    const v = below * dy + (kind === "center" ? 0 : centerAbove ? midY : b);
    const z = zBase + (kind === "center" ? 0 : mirror * (centerAbove ? midZ : w));
    return [center[0] + u * c - v * s, u * s + v * c, z];
  });
}

export function edgeKey(a: number, b: number) {
  return Math.min(a, b) + ":" + Math.max(a, b);
}

export function directedEdges([a, b, c]: Triangle): Edge[] {
  return [[a, b], [b, c], [c, a]];
}

const minus = (a: Point3, b: Point3): Point3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Point3, b: Point3) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
const cross = (a: Point3, b: Point3): Point3 => [
  a[1]*b[2] - a[2]*b[1], a[2]*b[0] - a[0]*b[2], a[0]*b[1] - a[1]*b[0],
];

export function signedFold(points: Point3[], edge: Edge, left: Triangle, right: Triangle) {
  const normal = ([a, b, c]: Triangle) => cross(minus(points[b], points[a]), minus(points[c], points[a]));
  const [a, b] = edge;
  const axis = minus(points[b], points[a]);
  const leftNormal = normal(left), rightNormal = normal(right);
  // With the edge directed along the left face, FOLD uses negative for mountains.
  return -Math.atan2(dot(cross(leftNormal, rightNormal), axis) / Math.hypot(...axis),
    dot(leftNormal, rightNormal)) / RADIANS;
}
