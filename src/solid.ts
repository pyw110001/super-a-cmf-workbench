import { clamp, RADIANS, REGION_CODE, type Point2, type Point3, type Region } from "./design.ts";
import { soleOutline } from "./layout.ts";
import type { Triangle } from "./lattice.ts";
import { CARRIER, LOAD_RADIUS, OUTSOLE, PAD, SIDE_NAME, solidRegion, type BlockSettings, type BlockSide,
  type LoadCase, type SolidDesign } from "./solidDesign.ts";
import { MeshBuilder, meshBounds, type PartRole, type SolidPart } from "./solidMesh.ts";
import { insetOutline } from "./trim.ts";
import { bindMountedPart, carrierFacets, carrierPatch, facetsNear, fitMounts, seatAt, seatExtents,
  type CarrierFacet, type Mount } from "./solidMount.ts";

const SNAP = 1e6;
const LANE_DEPTH = 18;
const MIN_LANE_DEPTH = 12;
const END_GAP = 1.4;
const PAD_GAP = .8;
const REF_RIB_SPAN = 3.2 / Math.cos(22 * RADIANS);
export const LANE_BANDS: Record<BlockSide, readonly [number, number]> = { lateral: [1, 2], medial: [6, 7] };

interface Station { x: number; ys: number[] }

export interface Block {
  id: string;
  side: BlockSide;
  region: Region;
  center: Point2;
  anchor: Point2;
  mount: Mount;
  facets: CarrierFacet[];
  settings: BlockSettings;
  length: number;
  depth: number;
  xMin: number;
  xMax: number;
  leftEnd: number;
  rightStart: number;
  rows: Station[];
  flatBottom: number;
  flatTop: number;
}

export interface SolidModel {
  design: SolidDesign;
  outline: Point2[];
  rows: Station[];
  blocks: Block[];
  counts: Record<Region, number>;
  backEnd: number;
  frontEnd: number;
  spine: Point2[];
  lower: (x: number) => number;
  upper: (x: number) => number;
  rocker: (x: number) => number;
  yBounds: (x: number) => Station;
}

export interface SolidLoad {
  kind: LoadCase;
  block: Block;
  center: Point2;
}

export interface BlockPose {
  part: SolidPart;
  walls: readonly [Triangle[], Triangle[]];
  stop: Point3 | null;
}

interface Slice { lowY: Point3; highY: Point3 }

const snap = (x: number) => Math.round(x * SNAP) / SNAP;
const smooth = (value: number) => {
  const t = clamp(value, 0, 1);
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

function chord(outline: Point2[], x: number): Point2 | null {
  let min = Infinity, max = -Infinity;
  outline.forEach(([ax, ay], i) => {
    const [bx, by] = outline[(i + 1) % outline.length];
    if (x < Math.min(ax,bx) - 1e-8 || x > Math.max(ax,bx) + 1e-8) return;
    if (Math.abs(bx - ax) < 1e-8) {
      min = Math.min(min, ay, by);
      max = Math.max(max, ay, by);
      return;
    }
    const y = mix(ay, by, clamp((x - ax) / (bx - ax), 0, 1));
    min = Math.min(min, y);
    max = Math.max(max, y);
  });
  return min === Infinity ? null : [min,max];
}

function station(outline: Point2[], inset: Point2[], x: number): Station {
  const [lo, hi] = chord(outline, x)!;
  const clear = chord(inset, x);
  const mid = (lo + hi) / 2;
  const spine = Math.min(7, (hi - lo) * .13);
  const left = Math.min(mid - spine, clear?.[0] ?? mid - spine);
  const right = Math.max(mid + spine, clear?.[1] ?? mid + spine);
  const gap = Math.min(2, (hi - lo) * .035);
  const leftInner = clamp(Math.min(left + LANE_DEPTH, mid - spine - gap), left, mid - spine);
  const rightInner = clamp(Math.max(right - LANE_DEPTH, mid + spine + gap), mid + spine, right);
  return { x, ys: [lo, left, leftInner, mid - spine, mid, mid + spine, rightInner, right, hi] };
}

function makeBlockDrafts(design: SolidDesign, yBounds: (x: number) => Station) {
  const { length } = design.sole;
  const pitch = length * .8 / design.perSide;
  const counts = { heel: 0, midfoot: 0, forefoot: 0 };
  const drafts: Omit<Block, "rows" | "depth" | "flatBottom" | "flatTop" | "anchor" | "mount" | "facets">[] = [];
  for (const side of ["lateral", "medial"] as const) {
    const [bandA, bandB] = LANE_BANDS[side];
    const sideCounts = { heel: 0, midfoot: 0, forefoot: 0 };
    const offset = side === "lateral" ? -.16 : .16;
    for (let i = 0; i < design.perSide; i++) {
      const x = snap(length * .1 + (i + .5 + offset) * pitch);
      const region = solidRegion(x, length);
      const settings = design.regions[region];
      const id = (side === "lateral" ? "L" : "M") + "-" + REGION_CODE[region] + (++sideCounts[region]);
      const ys = yBounds(x).ys;
      const half = settings.opening / 2 + REF_RIB_SPAN;
      const wallSpan = settings.rib / Math.cos(settings.angle * RADIANS);
      const xMin = snap(x - half), xMax = snap(x + half);
      const leftEnd = snap(xMin + wallSpan), rightStart = snap(xMax - wallSpan);
      const previous = drafts[drafts.length - 1];
      if (previous?.side === side && previous.xMax + PAD_GAP > xMin) {
        throw new Error(previous.id + " 与 " + id + " 的连接台间距小于 0.8 mm。减小该区孔宽或每侧块数。");
      }
      if (xMin <= .018 * length || xMax >= .982 * length) {
        throw new Error(id + " 的连接台进入鞋头或后跟收边。减小该区孔宽。");
      }
      if (rightStart <= leftEnd || ys[bandB] - ys[bandA] < MIN_LANE_DEPTH) {
        throw new Error(SIDE_NAME[side] + " " + id + " 的窗口或横向安装空间不足。调整孔宽、肋厚或鞋宽。");
      }
      counts[region]++;
      drafts.push({ id, side, region, center: [x,(ys[bandA] + ys[bandB]) / 2], settings, length: xMax - xMin,
        xMin, xMax, leftEnd, rightStart });
    }
  }
  return { counts, drafts };
}

export function buildSolid(design: SolidDesign): SolidModel {
  const { length } = design.sole;
  const outline = soleOutline(design.sole);
  const inset = insetOutline(outline, design.sole.margin + .12);
  const yBounds = (x: number) => station(outline, inset, x);
  const { counts, drafts } = makeBlockDrafts(design, yBounds);
  const rocker = (x: number) => {
    const t = x / length;
    return 2.2 * (1 - smooth(t / .13)) + 8 * smooth((t - .83) / .17);
  };
  const lower = (x: number) => rocker(x) + OUTSOLE + CARRIER;
  const upper = (x: number) =>
    rocker(x) + mix(design.stack.heel, design.stack.forefoot, smooth((x / length - .27) / .37)) - CARRIER;

  const columnCount = Math.ceil(length / 4);
  const xs = new Set(Array.from({ length: columnCount + 1 }, (_, index) => snap(index * length / columnCount)));
  xs.add(length);
  [Math.max(...outline.map(p => p[1])), Math.min(...outline.map(p => p[1]))].forEach(y => {
    xs.add(snap(outline.find(p => p[1] === y)![0]));
  });
  drafts.flatMap(block => [block.xMin, block.leftEnd, block.rightStart, block.xMax]).forEach(x => xs.add(x));
  const buildRows = () => [...xs].filter(x => x >= 0 && x <= length).sort((a,b) => a-b).map(yBounds);
  const initialRows=buildRows();
  const band=(rows: Station[],a:number,b:number):Point2[]=>[
    ...rows.map(row=>[row.x,row.ys[a]] as Point2),
    ...rows.slice().reverse().map(row=>[row.x,row.ys[b]] as Point2),
  ];
  const slots=drafts.map(draft=>{
    const [a,b]=LANE_BANDS[draft.side];
    const own=initialRows.filter(row=>row.x>=draft.xMin && row.x<=draft.xMax);
    const minDepth=Math.min(...own.map(row=>row.ys[b]-row.ys[a]));
    if (minDepth < MIN_LANE_DEPTH - 1e-6) {
      throw new Error(SIDE_NAME[draft.side]+" "+draft.id+" 靠近轮廓，安装宽度仅 "+
        minDepth.toFixed(1)+" mm。减小留边或孔宽，或加宽鞋底。");
    }
    const ys=yBounds(draft.center[0]).ys;
    return {...draft,rows:own,depth:ys[b]-ys[a],anchor:draft.center,
      yaw:design.blockYaw?.[draft.id]??draft.settings.yaw??0,perimeter:band(own,a,b)};
  });
  const mounts=fitMounts(slots,inset,band(initialRows,3,5),length);
  const limits=[...slots.flatMap(slot=>[slot.xMin,slot.xMax]),
    ...[...mounts.values()].flatMap(mount=>mount.perimeter.map(p=>p[0]))];
  const backEnd=snap(Math.min(...limits)-END_GAP),frontEnd=snap(Math.max(...limits)+END_GAP);
  xs.add(backEnd);xs.add(frontEnd);
  // The carrier and mounted connection surfaces use the same quad diagonals.
  const rows=buildRows();
  const carrier=slots.some(slot=>slot.yaw!==0)?carrierFacets(rows):[];
  const spine=band(rows.filter(row=>row.x>=backEnd && row.x<=frontEnd),3,5);
  const blocks=slots.map((slot):Block=>{
    const {yaw,perimeter,...draft}=slot;
    const mount=mounts.get(slot.id)!;
    const facets=yaw===0?[]:facetsNear(carrier,mount.perimeter,2);
    const seat=yaw===0?{
      lo:Math.min(...draft.rows.map(({x})=>lower(x))),
      hi:Math.max(...draft.rows.map(({x})=>upper(x))),
      span:Math.max(...draft.rows.map(({x})=>upper(x)-lower(x))),
    }:seatExtents(carrierPatch(facets,lower,upper),mount.perimeter);
    const run=(seat.span-2*PAD)/2*Math.tan(draft.settings.angle*RADIANS);
    if (!Number.isFinite(seat.lo) || draft.rightStart-draft.leftEnd-2*run<.55) {
      throw new Error(draft.id+" 的初始孔壁净距不足 0.55 mm。增大孔宽或减小肋厚、肋角。");
    }
    return {...draft,center:mount.center,mount,facets,flatBottom:seat.lo,flatTop:seat.hi};
  });
  return {design,outline,rows,blocks,counts,backEnd,frontEnd,spine,lower,upper,rocker,yBounds};
}

export function defaultBlock(model: SolidModel) {
  return model.blocks.find(block => block.side === "lateral" && block.region === "forefoot") ?? model.blocks[0];
}

export function makeSolidLoad(model: SolidModel, kind: LoadCase, selected: Block, station?: Point2): SolidLoad {
  const length = model.design.sole.length;
  const nearest = (x: number, candidates: Block[]) =>
    candidates.reduce((best, block) => Math.abs(block.center[0] - x) < Math.abs(best.center[0] - x) ? block : best);
  if (kind === "sample") return { kind, block: selected, center: selected.center };
  if (kind === "heel") {
    const block = nearest(length * .18, model.blocks.filter(item => item.side === "lateral"));
    return { kind, block, center: station??block.anchor };
  }
  if (kind === "forefoot") {
    const x = length * .76;
    const row = model.yBounds(x);
    const block = nearest(x, model.blocks.filter(item => item.side === "lateral"));
    return { kind, block, center: station??[x,row.ys[4]] };
  }
  return { kind, block: selected, center: [length * .5, model.yBounds(length * .5).ys[4]] };
}

export function imposedOffset(load: SolidLoad, travel: number, x: number, y: number) {
  if (load.kind === "uniform" || load.kind === "sample") return travel;
  return travel * (1 - smooth((Math.hypot(x - load.center[0], y - load.center[1]) - LOAD_RADIUS) / 15));
}

export function heightOnCarrier(model: SolidModel, load: SolidLoad, travel: number, x: number, y: number) {
  // Interpolate the actual triangles of the top carrier for overlays and the cut display.
  const i = Math.max(0, model.rows.findIndex(row => row.x >= x) - 1);
  const a = model.rows[i], b = model.rows[i + 1] ?? a;
  const u = clamp((x - a.x) / (b.x - a.x || 1), 0, 1);
  const span = a.ys.map((left, j) => mix(left, b.ys[j], u));
  const j = Math.max(0, span.findIndex(v => v >= y) - 1);
  const z = (row: Station, k: number) => model.upper(row.x) + CARRIER - imposedOffset(load,travel,row.x,row.ys[k]);
  const yl = mix(a.ys[j], b.ys[j + 1], u);
  if (y <= yl) {
    const cap = mix(a.ys[j],b.ys[j],u);
    const v = clamp((y - cap) / (b.ys[j + 1] - b.ys[j] || 1),0,u);
    return (1-u)*z(a,j) + (u-v)*z(b,j) + v*z(b,j+1);
  }
  const v = clamp((y - yl) / (a.ys[j + 1] - a.ys[j] || 1),0,1-u);
  return (1-u-v)*z(a,j) + u*z(b,j+1) + v*z(a,j+1);
}

function faceBetween(builder: MeshBuilder, a: Slice, b: Slice, c: Slice, d: Slice, side: "lowY" | "highY", flip: boolean) {
  builder.quad(a[side], b[side], c[side], d[side], flip);
}

export function poseBlock(model: SolidModel, block: Block, load: SolidLoad, travel: number, sample = false, wallsOnly=false): BlockPose {
  const builder = new MeshBuilder();
  const [bandA, bandB] = LANE_BANDS[block.side];
  const walls: [Triangle[], Triangle[]] = [[], []];
  const lowerPad: Slice[] = [], lowerHinge: Slice[] = [], upperHinge: Slice[] = [], upperPad: Slice[] = [];
  const ysAt = (row: Station) => [row.ys[bandA],row.ys[bandB]] as const;
  const rotated=block.mount.yaw!==0;
  const shift = (x:number,y:number) => imposedOffset(load,travel,x,y);
  const patch = rotated ? carrierPatch(block.facets,model.lower,(x,y)=>model.upper(x)-shift(x,y)) : [];
  const rest = rotated && travel!==0 ? carrierPatch(block.facets,model.lower,model.upper) : patch;
  const limits = (x:number,y:number,home=false) => rotated
    ? seatAt(home?rest:patch,...block.mount.xy(x,y))
    : [model.lower(x),model.upper(x)-(home?0:shift(x,y))];
  const makeSlice = (row: Station,height: (lo:number,hi:number)=>number):Slice=>{
    const on=(y:number):Point3=>{
      const [lo,hi]=limits(row.x,y);
      return [row.x,y,height(lo,hi)];
    };
    const [lo,hi]=ysAt(row);
    return {lowY:on(lo),highY:on(hi)};
  };
  let stop:Point3|null=null;
  for (const row of block.rows) {
    if (!stop) for (const y of ysAt(row)) {
      const [lo,hi]=limits(row.x,y);
      if (hi-lo<=2*PAD+.02) stop=[...block.mount.xy(row.x,y),hi-PAD];
    }
    lowerPad.push(makeSlice(row,lo=>rotated?0:sample?block.flatBottom:lo));
    lowerHinge.push(makeSlice(row,(lo,hi)=>rotated?PAD/(hi-lo):lo+PAD));
    upperHinge.push(makeSlice(row,(lo,hi)=>rotated?1-PAD/(hi-lo):hi-PAD));
    upperPad.push(makeSlice(row,(_,hi)=>rotated?1:sample?block.flatTop+hi-model.upper(row.x):hi));
  }

  const across = (a: Slice, b: Slice, lower: boolean) =>
    builder.quad(a.lowY,b.lowY,b.highY,a.highY,lower);
  const end = (a: Slice, b: Slice, lowerX: boolean) =>
    builder.quad(a.lowY,a.highY,b.highY,b.lowY,lowerX);

  for (let i = 0; i < block.rows.length - 1; i++) {
    across(lowerPad[i], lowerPad[i+1], true);
    across(upperPad[i], upperPad[i+1], false);
    faceBetween(builder, lowerPad[i],lowerPad[i+1],lowerHinge[i+1],lowerHinge[i],"lowY",false);
    faceBetween(builder, lowerPad[i],lowerPad[i+1],lowerHinge[i+1],lowerHinge[i],"highY",true);
    faceBetween(builder, upperHinge[i],upperHinge[i+1],upperPad[i+1],upperPad[i],"lowY",false);
    faceBetween(builder, upperHinge[i],upperHinge[i+1],upperPad[i+1],upperPad[i],"highY",true);
    if (block.rows[i].x >= block.leftEnd && block.rows[i+1].x <= block.rightStart) {
      across(lowerHinge[i],lowerHinge[i+1],false);
      across(upperHinge[i],upperHinge[i+1],true);
    }
  }

  const last = block.rows.length - 1;
  end(lowerPad[0],lowerHinge[0],true);
  end(upperHinge[0],upperPad[0],true);
  end(lowerPad[last],lowerHinge[last],false);
  end(upperHinge[last],upperPad[last],false);

  for (const sign of [1,-1] as const) {
    const [from,to] = sign === 1
      ? [0,block.rows.findIndex(row => row.x === block.leftEnd)]
      : [block.rows.findIndex(row => row.x === block.rightStart),last];
    const neutralX = (block.rows[from].x + block.rows[to].x) / 2;
    const offsets = ysAt(model.yBounds(neutralX)).map(y => {
      const [lo,hi]=limits(neutralX,y,true);
      const h=hi-lo-2*PAD;
      const run0=h/2*Math.tan(block.settings.angle*RADIANS);
      const link=Math.hypot(h/2,run0);
      const [a,b]=limits(neutralX,y);
      const separation=Math.max(0,b-a-2*PAD);
      return sign*Math.sqrt(Math.max(0,link*link-(separation/2)**2));
    });
    const knees = block.rows.slice(from,to+1).map((row, j) => {
      const i = from + j;
      const [lo,hi] = ysAt(row);
      // The two recessed outer knees give each thick fold a different facet at the side wall.
      const recess = sign === 1 ? 2.8 : 1.25;
      return {
        lowY: [row.x + offsets[0],lo + (block.side === "lateral" ? recess : 0),(lowerHinge[i].lowY[2] + upperHinge[i].lowY[2]) / 2],
        highY: [row.x + offsets[1],hi - (block.side === "medial" ? recess : 0),(lowerHinge[i].highY[2] + upperHinge[i].highY[2]) / 2],
      } satisfies Slice;
    });
    for (let i = from; i < to; i++) {
      const a = knees[i-from], b = knees[i-from+1];
      faceBetween(builder,lowerHinge[i],lowerHinge[i+1],b,a,"lowY",false);
      faceBetween(builder,lowerHinge[i],lowerHinge[i+1],b,a,"highY",true);
      faceBetween(builder,a,b,upperHinge[i+1],upperHinge[i],"lowY",false);
      faceBetween(builder,a,b,upperHinge[i+1],upperHinge[i],"highY",true);
    }
    for (const [index,flip] of [[from,true],[to,false]] as const) {
      const joint = knees[index-from];
      const faces = [...end(lowerHinge[index],joint,flip),...end(joint,upperHinge[index],flip)];
      if (sign === 1 && !flip) walls[0].push(...faces);
      if (sign === -1 && flip) walls[1].push(...faces);
    }
  }
  const shape=builder.closedPart(block.id,"block");
  if (!rotated) return {part:shape,walls,stop};
  const oriented={...shape,points:shape.points.map(([x,y,t]):Point3=>[...block.mount.xy(x,y),t])};
  const posed=bindMountedPart(oriented,walls,patch,sample?[block.flatBottom,block.flatTop-travel]:undefined,wallsOnly);
  return {...posed,stop};
}

type LayerPoint = (row: Station, channel: number, top: boolean) => Point3;

function loft(id: string, role: PartRole, rows: Station[], from: number, to: number, point: LayerPoint) {
  const builder = new MeshBuilder();
  const deck = rows.map(row => ({
    lower: row.ys.map((_, i) => point(row,i,false)),
    upper: row.ys.map((_, i) => point(row,i,true)),
  }));
  for (let i = 0; i < deck.length - 1; i++) {
    const a = deck[i], b = deck[i + 1];
    for (let j = from; j < to; j++) {
      builder.quad(a.lower[j],b.lower[j],b.lower[j+1],a.lower[j+1],true);
      builder.quad(a.upper[j],b.upper[j],b.upper[j+1],a.upper[j+1]);
    }
    builder.quad(a.lower[from],b.lower[from],b.upper[from],a.upper[from]);
    builder.quad(a.lower[to],b.lower[to],b.upper[to],a.upper[to],true);
  }
  const a = deck[0], b = deck[deck.length - 1];
  for (let j = from; j < to; j++) {
    builder.quad(a.lower[j],a.lower[j+1],a.upper[j+1],a.upper[j],true);
    builder.quad(b.lower[j],b.lower[j+1],b.upper[j+1],b.upper[j]);
  }
  return builder.closedPart(id,role);
}

export function solidAssembly(model: SolidModel, load: SolidLoad, travel: number) {
  if (load.kind === "sample") {
    const part = poseBlock(model,load.block,load,travel,true).part;
    return [part];
  }
  const { length } = model.design.sole;
  const rows = model.rows;
  const upper = (x: number,y: number) => model.upper(x) - imposedOffset(load,travel,x,y);
  const rubber = loft("OUTSOLE_RUBBER","rubber",rows,0,8,(row, i, top) => {
    const { x, ys } = row;
    if (top) return [x,ys[i],model.rocker(x) + OUTSOLE];
    return [mix(length / 2,x,.989),mix(ys[4],ys[i],.968),model.rocker(x)];
  });
  const lower = loft("LOWER_CARRIER","lower",rows,0,8,(row,i,top) =>
    [row.x,row.ys[i],model.lower(row.x) - (top ? 0 : CARRIER)]);
  const deck = loft("UPPER_CARRIER","upper",rows,0,8,(row,i,top) => {
    const y=row.ys[i], z=upper(row.x,y);
    return top ? [mix(length / 2,row.x,.991),mix(row.ys[4],y,.973),z+CARRIER] : [row.x,y,z];
  });
  const span = (a: number,b: number) => rows.filter(row => row.x >= a && row.x <= b);
  const support: LayerPoint = (row,i,top) =>
    [row.x,row.ys[i],top ? upper(row.x,row.ys[i]) : model.lower(row.x)];
  const spine = loft("CENTRAL_SUPPORT","spine",span(model.backEnd,model.frontEnd),3,5,support);
  const heel = loft("HEEL_TRANSITION","end",span(0,model.backEnd),0,8,support);
  const fore = loft("TOE_TRANSITION","end",span(model.frontEnd,length),0,8,support);
  return [rubber,lower,heel,spine,fore,...model.blocks.map(block => poseBlock(model,block,load,travel).part),deck];
}

export function sampleSolid(model: SolidModel, block: Block) {
  const part = poseBlock(model,block,makeSolidLoad(model,"sample",block),0,true).part;
  const { min } = meshBounds(part.points);
  return { ...part, points: part.points.map(([x,y,z]):Point3 => [x-min[0],y-min[1],z-min[2]]) };
}
