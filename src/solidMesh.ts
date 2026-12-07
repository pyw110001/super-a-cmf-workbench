import { ShapeUtils, Vector2 } from "three";
import type { Triangle } from "./lattice.ts";
import type { Point2, Point3 } from "./design.ts";
import { insideContour, signedArea } from "./trim.ts";

export interface SolidMesh {
  points: Point3[];
  faces: Triangle[];
}

export type PartRole = "rubber" | "lower" | "block" | "spine" | "end" | "upper";

export interface SolidPart extends SolidMesh {
  id: string;
  role: PartRole;
}

function vertexKey(point: Point3) {
  return point.map(n => Math.round(n * 1e7)).join("/");
}

export class MeshBuilder {
  readonly points: Point3[] = [];
  readonly faces: Triangle[] = [];
  private readonly vertices = new Map<string, number>();

  triangle(a: Point3, b: Point3, c: Point3) {
    const indices = [a, b, c].map(p => {
      const key = vertexKey(p);
      const found = this.vertices.get(key);
      if (found !== undefined) return found;
      const index = this.points.push(p) - 1;
      this.vertices.set(key, index);
      return index;
    }) as [number, number, number];
    if (new Set(indices).size < 3) return;
    this.faces.push(indices);
    return indices;
  }

  quad(a: Point3, b: Point3, c: Point3, d: Point3, flip = false) {
    const u = flip ? this.triangle(a, c, b) : this.triangle(a, b, c);
    const v = flip ? this.triangle(a, d, c) : this.triangle(a, c, d);
    return [u, v].filter(face => face !== undefined);
  }

  closedPart(id: string, role: PartRole): SolidPart {
    const part = { id, role, points: this.points, faces: this.faces };
    if (signedVolume(part) < 0) {
      this.faces.forEach((face, i) => { this.faces[i] = [face[0], face[2], face[1]]; });
    }
    return part;
  }
}

export function signedVolume({ points, faces }: SolidMesh) {
  return faces.reduce((sum, [i, j, k]) => {
    const [ax, ay, az] = points[i], [bx, by, bz] = points[j], [cx, cy, cz] = points[k];
    return sum + ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx);
  }, 0) / 6;
}

export function meshBounds(points: Point3[]) {
  const min: [number,number,number] = [Infinity, Infinity, Infinity];
  const max: [number,number,number] = [-Infinity, -Infinity, -Infinity];
  for (const point of points) {
    for (const i of [0, 1, 2] as const) {
      min[i] = Math.min(min[i], point[i]);
      max[i] = Math.max(max[i], point[i]);
    }
  }
  return { min, max };
}

export function sectionMesh(part: SolidPart, y: number): SolidMesh {
  // The plane is nudged by the caller so it never passes through a mesh vertex.
  const vertices = new Map<string, Point2>();
  const graph = new Map<string, Set<string>>();
  for (const face of part.faces) {
    const hits: string[] = [];
    face.forEach((id, i) => {
      const a = part.points[id], b = part.points[face[(i + 1) % 3]];
      if ((a[1] < y) === (b[1] < y)) return;
      const t = (y - a[1]) / (b[1] - a[1]);
      const point: Point2 = [a[0] + (b[0] - a[0]) * t, a[2] + (b[2] - a[2]) * t];
      const key = point.map(n => Math.round(n * 1e6)).join("/");
      vertices.set(key, point);
      hits.push(key);
    });
    if (hits.length !== 2 || hits[0] === hits[1]) continue;
    for (const [a, b] of [hits, hits.slice().reverse()]) {
      const next = graph.get(a) ?? new Set<string>();
      next.add(b);
      graph.set(a, next);
    }
  }

  const rings: Point2[][] = [];
  const visited = new Set<string>();
  for (const start of graph.keys()) {
    if (visited.has(start)) continue;
    const ring: Point2[] = [];
    let current: string | undefined = start;
    let previous: string | undefined;
    while (current !== undefined && !visited.has(current)) {
      visited.add(current);
      ring.push(vertices.get(current)!);
      const next: string | undefined = [...(graph.get(current) ?? [])].find(id => id !== previous);
      previous = current;
      current = next;
    }
    if (current === start && ring.length >= 3 && Math.abs(signedArea(ring)) > 1e-7) rings.push(ring);
  }

  const points: Point3[] = [], faces: Triangle[] = [];
  const ordered = rings.sort((a, b) => Math.abs(signedArea(b)) - Math.abs(signedArea(a)));
  const parents = ordered.map((ring, i) => {
    for (let j = i - 1; j >= 0; j--) {
      if (insideContour(ring[0], ordered[j])) return j;
    }
    return -1;
  });
  const depths: number[] = [];
  parents.forEach(parent => depths.push(parent === -1 ? 0 : depths[parent] + 1));
  ordered.forEach((ring, index) => {
    if (depths[index] % 2) return;
    const holes = ordered.filter((_, i) => parents[i] === index);
    const toVectors = (path: Point2[]) => path.map(([x,z]) => new Vector2(x,z));
    const start = points.length;
    for (const [x,z] of [ring, ...holes].flat()) points.push([x,y,z]);
    for (const face of ShapeUtils.triangulateShape(toVectors(ring), holes.map(toVectors))) {
      faces.push([start + face[0], start + face[1], start + face[2]]);
    }
  });
  return { points, faces };
}
