import { BufferGeometry, Float32BufferAttribute, Line3, Matrix4, Vector3 } from "three";
import { ExtendedTriangle, MeshBVH } from "three-mesh-bvh";
import { clamp, type Point3 } from "./design.ts";
import type { Triangle } from "./lattice.ts";
import { LANE_BANDS, type BlockPose, imposedOffset, poseBlock, type SolidLoad, type SolidModel } from "./solid.ts";
import { MAX_TRAVEL } from "./solidDesign.ts";
import { spineContact } from "./solidMount.ts";
import { meshBounds, type SolidPart } from "./solidMesh.ts";

export interface SolidContact {
  kind: "window" | "neighbour" | "height" | "support";
  ids: string[];
  point: Point3;
}

export interface SolidLimit {
  safe: number;
  at: number;
  contact: SolidContact | null;
}

interface BlockClearance {
  id: string;
  gap: number;
}

export interface SolidResult {
  requested: number;
  travel: number;
  clearance: BlockClearance;
  atLimit: boolean;
}

function triangles(points: Point3[], faces: Triangle[]) {
  return faces.map(([a,b,c]) => new ExtendedTriangle(new Vector3(...points[a]),new Vector3(...points[b]),new Vector3(...points[c])));
}

function contactPoint(first:ExtendedTriangle,second:ExtendedTriangle,segment:Line3,hit:Vector3):Point3|null {
  const test=first.intersectsTriangle as (other:ExtendedTriangle,line:Line3,quiet:boolean)=>boolean;
  if (!test.call(first,second,segment,true)) return null;
  segment.getCenter(hit);
  if (hit.lengthSq()<1e-12) first.closestPointToPoint(second.getMidpoint(hit),hit);
  return hit.toArray();
}

function intersection(a: ExtendedTriangle[], b: ExtendedTriangle[]): Point3 | null {
  const segment=new Line3(),point=new Vector3();
  for (const first of a) for (const second of b) {
    const hit=contactPoint(first,second,segment,point);
    if (hit) return hit;
  }
  return null;
}

function wallSurfaces({ part, walls }: BlockPose) {
  return [triangles(part.points,walls[0]),triangles(part.points,walls[1])] as const;
}

function poseWindowContact(pose: BlockPose) {
  const [left,right] = wallSurfaces(pose);
  // All inner wall patches are height ruled. When their longitudinal intervals
  // are disjoint, there can be no contact regardless of the transverse shear.
  const xs = (tris: ExtendedTriangle[]) => tris.flatMap(t => [t.a.x,t.b.x,t.c.x]);
  if (Math.max(...xs(left)) < Math.min(...xs(right)) - 1e-8) return null;
  const hit = intersection(left,right);
  return hit === null ? null : { kind:"window", ids:[pose.part.id],point:hit } satisfies SolidContact;
}

export function blockClearance(pose: BlockPose): BlockClearance {
  const [left,right] = wallSurfaces(pose);
  let gap = Infinity;
  for (const a of left) for (const b of right) gap = Math.min(gap,a.distanceToTriangle(b));
  return { id:pose.part.id, gap };
}

export function clearances(model: SolidModel, load: SolidLoad, travel: number) {
  const blocks = load.kind === "sample" ? [load.block] : model.blocks;
  return blocks.map(block => blockClearance(poseBlock(model,block,load,travel,load.kind === "sample",true)));
}

function possiblePairs(parts: SolidPart[]) {
  const bounds = parts.map(part => meshBounds(part.points));
  const pairs: [number,number][] = [];
  bounds.forEach((a,i) => {
    for (let j=i+1;j<parts.length;j++) {
      const b = bounds[j];
      if (a.min.some((lo,axis)=>lo>b.max[axis] || a.max[axis]<b.min[axis])) continue;
      pairs.push([i,j]);
    }
  });
  return pairs;
}

function neighbourContact(parts: SolidPart[]): SolidContact | null {
  const pairs=possiblePairs(parts);
  if (!pairs.length) return null;
  const trees=new Map<number,MeshBVH>();
  const tree=(i:number)=>{
    const cached=trees.get(i);
    if (cached) return cached;
    const {points,faces}=parts[i];
    const geometry=new BufferGeometry();
    geometry.setAttribute("position",new Float32BufferAttribute(points.flatMap(p=>[...p]),3));
    geometry.setIndex(faces.flatMap(face=>[...face]));
    const value=new MeshBVH(geometry);
    trees.set(i,value);
    return value;
  };
  const transform=new Matrix4(),segment=new Line3(),point=new Vector3();
  for (const [i,j] of pairs) {
    let hit:Point3|null=null;
    if (tree(i).bvhcast(tree(j),transform,{intersectsTriangles:(a,b)=>{
      hit=contactPoint(a,b,segment,point);
      return hit!==null;
    }}) && hit) return {kind:"neighbour",ids:[parts[i].id,parts[j].id],point:hit};
  }
  return null;
}

function supportContact(model:SolidModel,part:SolidPart):SolidContact|null {
  const point=spineContact(part,model.spine);
  return point?{kind:"support",ids:[part.id],point}:null;
}

export function analyzeSolid(model: SolidModel, load: SolidLoad, horizon = MAX_TRAVEL): SolidLimit {
  const sample = load.kind === "sample";
  const blocks = sample ? [load.block] : model.blocks;
  const posesAt = (d: number) => blocks.map(block => poseBlock(model,block,load,d,sample));
  const check = (d:number):SolidContact|null=>{
    const poses=posesAt(d);
    for (const [index,pose] of poses.entries()) {
      if (pose.stop) return {kind:"height",ids:[pose.part.id],point:pose.stop};
      const window=poseWindowContact(pose);
      if (window) return window;
      if (!sample && blocks[index].mount.yaw!==0) {
        const support=supportContact(model,pose.part);
        if (support) return support;
      }
    }
    return sample?null:neighbourContact(poses.map(pose=>pose.part));
  };
  const initial=check(0);
  if (initial) return { safe:0,at:0,contact:initial };

  let previous = 0;
  while (previous < horizon) {
    let high = Math.min(previous + .25,horizon);
    let contact = check(high);
    if (contact) {
      let low = previous;
      while (high - low > .004) {
        const candidate = (high + low) / 2;
        const hit = check(candidate);
        if (hit) { high = candidate; contact = hit; }
        else low = candidate;
      }
      return { safe:low,at:high,contact };
    }
    previous = high;
  }
  return { safe:horizon,at:horizon,contact:null };
}

export function solidResult(model: SolidModel, load: SolidLoad, limit: SolidLimit, requested: number): SolidResult {
  const travel = clamp(requested,0,limit.safe);
  const all = clearances(model,load,travel);
  const local = load.kind==="heel" || load.kind==="forefoot";
  const directlyLoaded = local ? model.blocks.filter(block => block.region===load.kind && block.rows.some(({x,ys}) =>
    LANE_BANDS[block.side].some(i => imposedOffset(load,1,...block.mount.xy(x,ys[i]))>1e-4))) : [];
  const gaps = directlyLoaded.length ? all.filter(item=>directlyLoaded.some(block=>block.id===item.id)) : all;
  const clearance = gaps.reduce((best,gap) => gap.gap < best.gap ? gap : best);
  return { requested,travel,clearance,atLimit:limit.contact !== null && requested >= limit.safe };
}

export const CONTACT_LABEL: Record<SolidContact["kind"],string> = {
  window:"孔壁接触", neighbour:"邻块接触", height:"肋间高度限位", support:"中央支撑带接触",
};
