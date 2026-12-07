import ClipperLib from "clipper-lib";
import { ShapeUtils, Vector2 } from "three";
import type { Point2, Point3 } from "./design.ts";
import type { Triangle } from "./lattice.ts";

const EPS = 1e-7;
const INTEGER_SCALE = 100_000;
export const planar = ([x,y]: Point3): Point2 => [x,y];

export function signedArea(points: readonly Point2[]) {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    sum += a[0] * b[1] - a[1] * b[0];
  }
  return sum / 2;
}

export function insetOutline(outline: Point2[], margin: number): Point2[] {
  if (margin === 0) return outline;
  const path = outline.map(([x,y]) => ({ X: Math.round(x * INTEGER_SCALE), Y: Math.round(y * INTEGER_SCALE) }));
  if (!ClipperLib.Clipper.Orientation(path)) path.reverse();
  const offset = new ClipperLib.ClipperOffset(2);
  offset.AddPath(path, ClipperLib.JoinType.jtMiter, ClipperLib.EndType.etClosedPolygon);
  const solution: ClipperLib.Paths = [];
  offset.Execute(solution, -margin * INTEGER_SCALE);
  if (solution.length !== 1) throw new Error("留边使鞋底内部区域分离，请减小边缘留量。");
  const contour: Point2[] = solution[0].map(({ X, Y }) => [X / INTEGER_SCALE, Y / INTEGER_SCALE]);
  return signedArea(contour) < 0 ? contour.reverse() : contour;
}

export const orient = (a: Point2,b: Point2,p: Point2) =>
  (b[0] - a[0])*(p[1] - a[1]) - (b[1] - a[1])*(p[0] - a[0]);

export interface Bounds2 {
  minX: number; maxX: number; minY: number; maxY: number;
}

export function bounds2(points: readonly Point2[]): Bounds2 {
  const result = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
  for (const [x,y] of points) {
    result.minX = Math.min(result.minX,x);
    result.maxX = Math.max(result.maxX,x);
    result.minY = Math.min(result.minY,y);
    result.maxY = Math.max(result.maxY,y);
  }
  return result;
}

function overlaps(a: Bounds2,b: Bounds2) {
  return a.minX <= b.maxX && b.minX <= a.maxX && a.minY <= b.maxY && b.minY <= a.maxY;
}

export function clipHalfPlane(poly: Point2[], distance: (point: Point2) => number) {
  const result: Point2[] = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length];
    const dp = distance(p), dq = distance(q);
    const aIn = dp >= -1e-10, bIn = dq >= -1e-10;
    if (aIn) result.push(p);
    if (aIn !== bIn) {
      const t = dp / (dp - dq);
      if (t > 1e-10 && t < 1 - 1e-10) result.push([p[0] + (q[0]-p[0])*t, p[1] + (q[1]-p[1])*t]);
    }
  }
  return result;
}

export interface Binding {
  source: Triangle;
  weights: Point3;
}

function bind([a,b,c]: Triangle, point: Point2, projected: Point2[]): Binding {
  const p = projected[a], q = projected[b], r = projected[c];
  const total = orient(p,q,r);
  const u = orient(q,r,point) / total;
  const v = orient(r,p,point) / total;
  return { source: [a,b,c], weights: [u,v,1-u-v] };
}

export interface TrimmedFace {
  vertices: Triangle;
  parent: number;
}

export function trimToSole(outline: Point2[], projected: Point2[], parents: Triangle[]) {
  const mask = ShapeUtils.triangulateShape(outline.map(([x,y]) => new Vector2(x,y)), [])
    .map(indices => {
      const points = indices.map(i => outline[i]);
      if (signedArea(points) < 0) points.reverse();
      return { points, bounds: bounds2(points) };
    });
  const points: Point2[] = [];
  const bindings: Binding[] = [];
  const faces: TrimmedFace[] = [];
  const bins = new Map<string, number[]>();
  function vertex(point: Point2, parent: Triangle) {
    const x = Math.floor(point[0]/EPS), y = Math.floor(point[1]/EPS);
    for (let dx=-1; dx<=1; dx++) for(let dy=-1; dy<=1; dy++) {
      for (const id of bins.get((x+dx)+":"+(y+dy)) ?? []) {
        const p=points[id];
        if (Math.abs(p[0]-point[0]) < EPS && Math.abs(p[1]-point[1]) < EPS) return id;
      }
    }
    const id = points.length;
    points.push(point);
    bindings.push(bind(parent, point, projected));
    const key = x+":"+y;
    const bin = bins.get(key) ?? [];
    bin.push(id);
    bins.set(key,bin);
    return id;
  }

  parents.forEach((parent, id) => {
    const subject = parent.map(i => projected[i]);
    const extent = bounds2(subject);
    for (const { points: clip, bounds } of mask) {
      if (!overlaps(extent, bounds)) continue;
      let piece = subject;
      for (let i=0; i<3 && piece.length>=3; i++) {
        piece = clipHalfPlane(piece, p => orient(clip[i],clip[(i+1)%3],p));
      }
      if (piece.length < 3 || signedArea(piece) < 1e-10) continue;
      const mapped = piece.map(p => vertex(p,parent));
      const ring = mapped.filter((index,i) => index !== mapped[(i+mapped.length-1)%mapped.length]);
      if (ring.length === 3) {
        faces.push({ vertices: [ring[0],ring[1],ring[2]], parent: id });
      } else if (ring.length > 3) {
        // A centroid fan retains every boundary subdivision on adjacent overlay triangles.
        const center: Point2 = [
          ring.reduce((sum, i) => sum + points[i][0],0)/ring.length,
          ring.reduce((sum, i) => sum + points[i][1],0)/ring.length,
        ];
        const mid = vertex(center,parent);
        ring.forEach((i,j) => faces.push({ vertices: [mid,i,ring[(j+1)%ring.length]], parent: id }));
      }
    }
  });
  return { points, bindings, faces };
}

export function sectionArea(poly: Point2[],from: number,to: number) {
  const section = clipHalfPlane(clipHalfPlane(poly,p=>p[0]-from),p=>to-p[0]);
  return Math.abs(signedArea(section));
}

export function insideContour(p: Point2, outline: Point2[]) {
  let inside = false;
  for (let i=0; i<outline.length; i++) {
    const a=outline[i], b=outline[(i+1)%outline.length];
    if (Math.abs(orient(a,b,p)) < 1e-7 &&
      p[0] >= Math.min(a[0],b[0])-EPS && p[0] <= Math.max(a[0],b[0])+EPS &&
      p[1] >= Math.min(a[1],b[1])-EPS && p[1] <= Math.max(a[1],b[1])+EPS) return true;
    if ((a[1]>p[1]) !== (b[1]>p[1]) &&
      p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0]) inside = !inside;
  }
  return inside;
}

export function crossesContour(a: Point2,b: Point2, outline: Point2[]) {
  for (let i=0; i<outline.length; i++) {
    const p=outline[i], q=outline[(i+1)%outline.length];
    if (Math.max(a[0],b[0]) < Math.min(p[0],q[0]) || Math.max(p[0],q[0]) < Math.min(a[0],b[0]) ||
        Math.max(a[1],b[1]) < Math.min(p[1],q[1]) || Math.max(p[1],q[1]) < Math.min(a[1],b[1])) continue;
    if (orient(a,b,p)*orient(a,b,q) < -1e-10 && orient(p,q,a)*orient(p,q,b) < -1e-10) return true;
  }
  return false;
}
