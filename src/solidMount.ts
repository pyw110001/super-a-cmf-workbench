import { clamp, RADIANS, type Point2, type Point3 } from "./design.ts";
import type { Triangle } from "./lattice.ts";
import type { BlockSide } from "./solidDesign.ts";
import { MeshBuilder, type SolidPart } from "./solidMesh.ts";
import { bounds2, clipHalfPlane, crossesContour, insideContour, orient, type Bounds2 } from "./trim.ts";

const EPS=1e-7;
const PAD_GAP=.8;
export const MOUNT_SHIFT=6;

interface Footprint {
  id:string;
  side:BlockSide;
  anchor:Point2;
  yaw:number;
  perimeter:Point2[];
}

export interface Mount {
  yaw:number;
  inset:number;
  center:Point2;
  perimeter:Point2[];
  xy:(x:number,y:number)=>Point2;
}

function separated(a: Bounds2,b: Bounds2,gap=0) {
  return a.maxX+gap<b.minX || b.maxX+gap<a.minX || a.maxY+gap<b.minY || b.maxY+gap<a.minY;
}

function segments(points: Point2[]) {
  return points.map((p,i)=>[p,points[(i+1)%points.length]] as const);
}

function pointDistance([x,y]: Point2,[ax,ay]: Point2,[bx,by]: Point2) {
  const dx=bx-ax,dy=by-ay;
  const u=clamp(((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy||1),0,1);
  return Math.hypot(x-ax-u*dx,y-ay-u*dy);
}

function near(p: Point2[],q: Point2[],clearance:number) {
  if (separated(bounds2(p),bounds2(q),clearance)) return false;
  const a=segments(p),b=segments(q);
  return p.some(v=>insideContour(v,q)) || q.some(v=>insideContour(v,p)) ||
    a.some(([u,v])=>crossesContour(u,v,q)) ||
    p.some(v=>b.some(([u,w])=>pointDistance(v,u,w)<clearance-EPS)) ||
    q.some(v=>a.some(([u,w])=>pointDistance(v,u,w)<clearance-EPS));
}

export function fitMounts(footprints: Footprint[],inset: Point2[],spine: Point2[],length:number) {
  const mounts=new Map<string,Mount>();
  footprints.forEach(({id,anchor,yaw,perimeter})=>{
    if (yaw===0) mounts.set(id,{yaw,inset:0,center:anchor,perimeter,xy:(x,y)=>[x,y]});
  });
  for (const {id,side,anchor:[ax,ay],yaw,perimeter} of footprints) {
    if (yaw===0) continue;
    const cos=Math.cos(yaw*RADIANS),sin=Math.sin(yaw*RADIANS);
    const inward=side==="lateral"?1:-1;
    let reason="安装空间不足";
    let fitted=false;
    for (let shift=0;shift<=MOUNT_SHIFT;shift+=.25) {
      const xy=(x:number,y:number):Point2=>[ax+(x-ax)*cos-(y-ay)*sin,ay+(x-ax)*sin+(y-ay)*cos+shift*inward];
      const placed=perimeter.map(([x,y])=>xy(x,y));
      if (placed.some(p=>p[0]<length*.018 || p[0]>length*.982 || !insideContour(p,inset)) ||
        segments(placed).some(([a,b])=>crossesContour(a,b,inset))) {
        reason="连接台超出鞋底留边或进入鞋头、后跟过渡区";
        continue;
      }
      if (near(placed,spine,PAD_GAP)) {
        reason="连接台与中央支撑带间距不足";
        continue;
      }
      const other=[...mounts].find(([,item])=>near(placed,item.perimeter,PAD_GAP));
      if (other) {
        reason="连接台与 "+other[0]+" 的间距不足 0.8 mm";
        continue;
      }
      mounts.set(id,{yaw,inset:shift,center:[ax,ay+shift*inward],perimeter:placed,xy});
      fitted=true;
      break;
    }
    if (!fitted) throw new Error(id+" 方位角 "+yaw+"° 无法装配。"+reason+"。");
  }
  return mounts;
}

type Ring = readonly [Point2,Point2,Point2];

export interface CarrierFacet {
  id:number;
  ring:Ring;
  bounds:Bounds2;
  area:number;
}

interface Rail { x:number; ys:number[] }
type Height = (x:number,y:number)=>number;
type SeatHeights = readonly [bottom:number,top:number];

const planar = ([x,y]: Point3):Point2=>[x,y];

export function carrierFacets(rows: Rail[]) {
  const facets:CarrierFacet[]=[];
  for (let i=0;i<rows.length-1;i++) {
    const a=rows[i],b=rows[i+1];
    for (let j=0;j<a.ys.length-1;j++) {
      const p:Point2=[a.x,a.ys[j]],q:Point2=[b.x,b.ys[j]],r:Point2=[b.x,b.ys[j+1]],s:Point2=[a.x,a.ys[j+1]];
      for (const ring of [[p,q,r],[p,r,s]] as const) {
        const area=orient(...ring);
        if (area>1e-10) facets.push({id:facets.length,ring,area,bounds:bounds2([...ring])});
      }
    }
  }
  return facets;
}

export function facetsNear(facets: CarrierFacet[],points: Point2[],margin=0) {
  const box=bounds2(points);
  return facets.filter(face=>!separated(face.bounds,box,margin));
}

function weights(facet: CarrierFacet,p: Point2) {
  const [a,b,c]=facet.ring;
  const u=orient(b,c,p)/facet.area,v=orient(c,a,p)/facet.area;
  return [u,v,1-u-v];
}

interface CarrierPatch {
  facet:CarrierFacet;
  lower: number[];
  upper: number[];
}

export function carrierPatch(facets: CarrierFacet[], lower:Height, upper:Height) {
  return facets.map(facet=>({facet, lower:facet.ring.map(p=>lower(...p)), upper:facet.ring.map(p=>upper(...p))}));
}

function heights(face: CarrierPatch,p: Point2): SeatHeights {
  const bary=weights(face.facet,p);
  const h=(values: number[])=>bary.reduce((sum,w,i)=>sum+w*values[i],0);
  return [h(face.lower),h(face.upper)];
}

export function seatAt(patches: CarrierPatch[],x:number,y:number):SeatHeights {
  const p:Point2=[x,y];
  const exact=patches.find(({facet:{bounds,ring}})=>x>=bounds.minX-EPS && x<=bounds.maxX+EPS &&
    y>=bounds.minY-EPS && y<=bounds.maxY+EPS && ring.every((q,i)=>orient(q,ring[(i+1)%3],p)>=-EPS));
  if (!exact) throw new Error("块体承托点超出支承面。");
  return heights(exact,p);
}

export function seatExtents(patches: CarrierPatch[],perimeter: Point2[]) {
  let lo=Infinity,hi=-Infinity,span=0;
  for (const patch of patches) {
    let poly=perimeter;
    const {ring}=patch.facet;
    if (separated(bounds2(poly),patch.facet.bounds)) continue;
    for (let i=0;i<3 && poly.length;i++) poly=clipHalfPlane(poly,p=>orient(ring[i],ring[(i+1)%3],p));
    for (const p of poly) {
      const [a,b]=heights(patch,p);
      lo=Math.min(lo,a); hi=Math.max(hi,b); span=Math.max(span,b-a);
    }
  }
  return {lo,hi,span};
}

// In the block's reference mesh z is its normalized height. The other two
// entries bind the end faces of a flat test sample through the same overlay.
type Vertex = readonly [x:number,y:number,t:number,bottomFixture:number,topFixture:number];

function planeClip(poly: Vertex[],a:Point2,b:Point2) {
  const distance=(p:Vertex)=>orient(a,b,[p[0],p[1]]);
  const out:Vertex[]=[];
  for (let i=0;i<poly.length;i++) {
    const p=poly[i],q=poly[(i+1)%poly.length],dp=distance(p),dq=distance(q);
    const inP=dp>=-1e-9,inQ=dq>=-1e-9;
    if (inP) out.push(p);
    if (inP!==inQ) {
      const f=dp/(dp-dq);
      if (f>1e-9 && f<1-1e-9) out.push(p.map((n,k)=>n+(q[k]-n)*f) as unknown as Vertex);
    }
  }
  return out;
}

function area3(a:Vertex,b:Vertex,c:Vertex) {
  const x=b[0]-a[0],y=b[1]-a[1],z=b[2]-a[2],u=c[0]-a[0],v=c[1]-a[1],w=c[2]-a[2];
  return Math.hypot(y*w-z*v,z*u-x*w,x*v-y*u);
}

function key(face: Triangle) {return [...face].sort((a,b)=>a-b).join("/");}

export function bindMountedPart(part: SolidPart,walls: readonly [Triangle[],Triangle[]],patches: CarrierPatch[],
  fixture?:SeatHeights, wallsOnly=false) {
  const builder=new MeshBuilder();
  const boundWalls:[Triangle[],Triangle[]]=[[],[]];
  const wallMap=new Map(walls.flatMap((group,side)=>group.map(face=>[key(face),side as 0|1] as const)));
  const vertices=part.points.map(([x,y,t]):Vertex=>[x,y,t,t===0?1:0,t===1?1:0]);
  for (const face of part.faces) {
    const side=wallMap.get(key(face));
    if (wallsOnly && side===undefined) continue;
    const source=face.map(i=>vertices[i]);
    const xy=source.map(x=>[x[0],x[1]] as Point2);
    const box=bounds2(xy);
    const narrow=Math.abs(orient(xy[0],xy[1],xy[2]))<1e-8;
    for (const patch of patches) {
      const carrier=patch.facet;
      if (separated(box,carrier.bounds,EPS)) continue;
      let poly=source;
      for (let i=0;i<3 && poly.length>=3;i++) poly=planeClip(poly,carrier.ring[i],carrier.ring[(i+1)%3]);
      if (poly.length<3) continue;
      const mid=poly[0].map((_,i)=>poly.reduce((sum,p)=>sum+p[i],0)/poly.length) as unknown as Vertex;
      if (narrow && patches.some(item=>item.facet.id<carrier.id && item.facet.ring.every((p,i)=>
        orient(p,item.facet.ring[(i+1)%3],[mid[0],mid[1]])>=-1e-9))) continue;
      const at=(v:Vertex):Point3=>{
        const [x,y,t,b,tPlate]=v;
        const [lo,hi]=heights(patch,[x,y]);
        const z=lo+(hi-lo)*t;
        return [x,y,fixture?z+(fixture[0]-lo)*b+(fixture[1]-hi)*tPlate:z];
      };
      const add=(a:Vertex,b:Vertex,c:Vertex)=>{
        if (area3(a,b,c)<=1e-10) return;
        const triangle=builder.triangle(at(a),at(b),at(c));
        if (triangle && side!==undefined) boundWalls[side].push(triangle);
      };
      if (poly.length===3) add(poly[0],poly[1],poly[2]);
      else for (let i=0;i<poly.length;i++) add(mid,poly[i],poly[(i+1)%poly.length]);
    }
  }
  return {part:builder.closedPart(part.id,part.role),walls:boundWalls};
}

export function spineContact(part: SolidPart, perimeter: Point2[]):Point3|null {
  const box=bounds2(perimeter);
  if (separated(bounds2(part.points.map(planar)),box)) return null;
  for (const face of part.faces) {
    const points=face.map(index=>part.points[index]);
    const edge=points.map(planar);
    if (separated(bounds2(edge),box)) continue;
    const inside=edge.findIndex(p=>insideContour(p,perimeter));
    if (inside>=0) return points[inside];
    if (near(edge,perimeter,0)) {
      return [0,1,2].map(i=>points.reduce((sum,p)=>sum+p[i],0)/3) as unknown as Point3;
    }
  }
  return null;
}
