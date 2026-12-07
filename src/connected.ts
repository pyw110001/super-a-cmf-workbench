import { REGIONS, REGION_CODE, clamp, type Point2, type Point3, type Region } from "./design.ts";
import { branchHeight, foldParameter, parameterAtTravel, type ConnectedDesign } from "./connectedDesign.ts";
import { classify, soleOutline } from "./layout.ts";
import { directedEdges, edgeKey, latticePose, makeLattice, signedFold, type Edge, type Lattice, type Triangle } from "./lattice.ts";
import { bounds2, crossesContour, insetOutline, insideContour, planar, sectionArea, signedArea, trimToSole, type Binding } from "./trim.ts";

export interface SheetFace {
  vertices: Triangle;
  cell: number;
  parent: number;
}

export interface SheetEdge {
  vertices: Edge;
  faces: number[];
  assignment: "B" | "M" | "V" | "F";
  hinge?: Edge;
}

export interface SheetCell {
  id: string;
  region: Region;
  projectedArea: number;
  center: Point2;
  neighbors: number[];
  faces: number[];
  creases: number[];
}

export interface Sheet {
  design: ConnectedDesign;
  lattice: Lattice;
  bindings: Binding[];
  faces: SheetFace[];
  edges: SheetEdge[];
  cells: SheetCell[];
  outline: Point2[];
  inset: Point2[];
  counts: Record<Region, number>;
  zoneArea: Record<Region, number>;
  coverage: Record<Region, number> & { total: number };
  initialParameter: number;
  initialHeight: number;
  initialWidth: number;
  flat: Point3[];
  assembled: Point3[];
  plate: { center: Point2; length: number; width: number };
}

function applyBindings(bindings: Binding[], points: Point3[]): Point3[] {
  return bindings.map(({ source: [a,b,c], weights: [u,v,w] }) => [
    points[a][0]*u + points[b][0]*v + points[c][0]*w,
    points[a][1]*u + points[b][1]*v + points[c][1]*w,
    points[a][2]*u + points[b][2]*v + points[c][2]*w,
  ]);
}

function linkEdges(faces: SheetFace[], lattice: Lattice, samples: Point3[], cells: SheetCell[]) {
  const map = new Map<string, SheetEdge>();
  faces.forEach(({vertices},i) => {
    for (const edge of directedEdges(vertices)) {
      const key = edgeKey(...edge);
      const prior = map.get(key);
      if (prior) prior.faces.push(i);
      else map.set(key, { vertices: edge, faces: [i], assignment: "B" });
    }
  });

  const neighbors = cells.map(() => new Set<number>());
  const edges = Array.from(map.values());
  edges.forEach((entry,i) => {
    if (entry.faces.length > 2) throw new Error("裁边网格出现多重共边。");
    if (entry.faces.length === 1) return;
    entry.assignment = "F";
    const [left,right] = entry.faces.map(n=>faces[n]);
    if (left.cell !== right.cell) {
      neighbors[left.cell].add(right.cell);
      neighbors[right.cell].add(left.cell);
    }
    if (left.parent === right.parent) return;
    const a = lattice.faces[left.parent].vertices;
    const b = lattice.faces[right.parent].vertices;
    const shared = directedEdges(a).find(([u,v]) => b.includes(u) && b.includes(v));
    if (!shared) throw new Error("相接裁片缺少对应的原始折边。");
    const angle = signedFold(samples,shared,a,b);
    if (Math.abs(angle) < 1e-7) return;
    entry.hinge = shared;
    entry.assignment = angle < 0 ? "M" : "V";
    cells[left.cell].creases.push(i);
    if (right.cell !== left.cell) cells[right.cell].creases.push(i);
  });
  cells.forEach((cell,i)=>{cell.neighbors=[...neighbors[i]].sort((a,b)=>a-b);});
  return edges;
}

export function buildSheet(design: ConnectedDesign): Sheet {
  const outline = soleOutline(design.sole);
  const inset = insetOutline(outline,design.sole.margin);
  const lattice = makeLattice(design,inset);
  const initialParameter = foldParameter(design);
  const original = latticePose(lattice,initialParameter);
  const trimmed = trimToSole(inset,original.map(planar),lattice.faces.map(f=>f.vertices));
  const parents = new Map<number, number[]>();
  trimmed.faces.forEach((face,i)=>{
    const raw = lattice.faces[face.parent].cell;
    const items = parents.get(raw) ?? [];
    items.push(i);
    parents.set(raw,items);
  });

  const cells: SheetCell[] = [];
  const counts = { forefoot:0,midfoot:0,heel:0 };
  const rawMap = new Map<number,number>();
  const ordered = [...parents.keys()].sort((a,b)=>{
    const p=original[lattice.centers[a]], q=original[lattice.centers[b]];
    return p[0]-q[0] || p[1]-q[1];
  });
  for (const raw of ordered) {
    const coordinate = original[lattice.centers[raw]];
    const region = classify(coordinate[0],design.sole.length);
    const id = REGION_CODE[region]+"-"+String(++counts[region]).padStart(2,"0");
    rawMap.set(raw,cells.length);
    const cellFaces = parents.get(raw)!;
    const projectedArea = cellFaces.reduce((sum,i) =>
      sum+signedArea(trimmed.faces[i].vertices.map(id=>trimmed.points[id])),0);
    cells.push({ id,region,projectedArea,center:planar(coordinate),neighbors:[],creases:[],faces:cellFaces });
  }
  const faces: SheetFace[] = trimmed.faces.map(f=>({...f,cell:rawMap.get(lattice.faces[f.parent].cell)!}));
  const sampleW = Math.min(lattice.b,...lattice.halfSteps) * .35;
  const edges = linkEdges(faces,lattice,latticePose(lattice,sampleW),cells);
  const flat = applyBindings(trimmed.bindings,latticePose(lattice,0));
  const assembled = applyBindings(trimmed.bindings,original);

  const len = design.sole.length;
  const zones: Record<Region,Point2> = { heel:[0,.25*len],midfoot:[.25*len,.60*len],forefoot:[.60*len,len] };
  const zoneArea = { forefoot:0,midfoot:0,heel:0 };
  const occupied = { ...zoneArea };
  let filled = 0;
  for (const face of faces) {
    const polygon = face.vertices.map(id=>trimmed.points[id]);
    filled += signedArea(polygon);
    const small = Math.min(...polygon.map(p=>p[0]));
    const large = Math.max(...polygon.map(p=>p[0]));
    for (const zone of REGIONS) {
      const [a,b] = zones[zone];
      if (small < b && large > a) occupied[zone] += sectionArea(polygon,a,b);
    }
  }
  const fraction = (covered: number, available: number) => available > 0 ? clamp(covered/available,0,1) : 0;
  const coverage = { ...zoneArea, total:fraction(filled,Math.abs(signedArea(inset))) };
  for (const zone of REGIONS) {
    zoneArea[zone]=sectionArea(inset,...zones[zone]);
    coverage[zone]=fraction(occupied[zone],zoneArea[zone]);
  }
  const home = bounds2(assembled.map(planar));
  // Keep the physical platen footprint fixed through the stroke.
  const reach = bounds2([...flat,...assembled].map(planar));
  const plate = {
    length:Math.max(reach.maxX-reach.minX,len)+18,
    width:Math.max(reach.maxY-reach.minY,design.sole.width)+18,
    center:[(reach.minX+reach.maxX)/2,(reach.minY+reach.maxY)/2] as Point2,
  };
  return {
    design,lattice,bindings:trimmed.bindings,faces,edges,cells,outline,inset,counts,zoneArea,coverage,
    initialParameter,initialHeight:branchHeight(lattice.b,initialParameter),initialWidth:home.maxY-home.minY,
    flat,assembled,plate,
  };
}

export function sheetPose(sheet: Sheet, displacement: number) {
  const w = parameterAtTravel(sheet.lattice.b,sheet.initialParameter,displacement);
  const points = displacement <= 0 ? sheet.assembled : w === 0 ? sheet.flat
    : applyBindings(sheet.bindings,latticePose(sheet.lattice,w));
  const xy = bounds2(points.map(planar));
  const width = xy.maxY-xy.minY;
  return { w,points,width,expansion:width-sheet.initialWidth,height:branchHeight(sheet.lattice.b,w) };
}

export function sheetAngles(sheet: Sheet,w: number) {
  const points = latticePose(sheet.lattice,w);
  return sheet.edges.map(edge => {
    if (!edge.hinge) return 0;
    const [a,b] = edge.faces.map(index=>sheet.lattice.faces[sheet.faces[index].parent].vertices);
    return signedFold(points,edge.hinge,a,b);
  });
}

export function edgeOutlineStatus(sheet: Sheet, points: Point3[]) {
  const outside: Edge[] = [];
  const pointStatus = new Map<number,boolean>();
  const contains = (index: number) => {
    const found=pointStatus.get(index);
    if (found !== undefined) return found;
    const result=insideContour(planar(points[index]),sheet.outline);
    pointStatus.set(index,result);
    return result;
  };
  for (const { assignment,vertices:[a,b] } of sheet.edges) {
    if (assignment !== "B") continue;
    if (!contains(a) || !contains(b) || crossesContour(planar(points[a]),planar(points[b]),sheet.outline)) {
      outside.push([a,b]);
    }
  }
  return outside;
}

export function firstOutlineCrossing(sheet: Sheet): number | null {
  const max = sheet.initialHeight;
  for (let clear = 0; clear < max;) {
    const next = Math.min(clear + .25, max);
    if (edgeOutlineStatus(sheet,sheetPose(sheet,next).points).length) {
      let lo=clear, hi=next;
      while (hi-lo > .001) {
        const mid=(hi+lo)/2;
        if (edgeOutlineStatus(sheet,sheetPose(sheet,mid).points).length) hi=mid;
        else lo=mid;
      }
      return hi;
    }
    clear=next;
  }
  return null;
}
