import assert from "node:assert/strict";
import test from "node:test";
import { readWorkbenchScheme, writeWorkbenchProject } from "../src/connectedFiles.ts";
import { newProject } from "../src/project.ts";
import type { Point3 } from "../src/design.ts";
import type { Triangle } from "../src/lattice.ts";
import { buildSolid, defaultBlock, imposedOffset, makeSolidLoad, poseBlock, sampleSolid, solidAssembly } from "../src/solid.ts";
import { blockStl, solidObj, writeSolidScheme } from "../src/solidFiles.ts";
import { SOLID_PRESETS, solidPreset } from "../src/solidDesign.ts";
import { analyzeSolid, clearances, solidResult } from "../src/solidMotion.ts";
import { meshBounds, sectionMesh, signedVolume, type SolidPart } from "../src/solidMesh.ts";
import { carrierPatch, seatAt } from "../src/solidMount.ts";

const key = (point: Point3) => point.map(value=>Math.round(value*1e6)).join("/");
const faceKey = (points: Point3[], face: Triangle) => face.map(index=>key(points[index])).sort().join("|");

function checkClosed({id,faces,points}: SolidPart) {
  const edges = new Map<string, number[]>();
  const links = new Map<number,Set<number>>();
  for (const face of faces) {
    const [a,b,c]=face.map(i=>points[i]);
    const [ux,uy,uz]=b.map((value,i)=>value-a[i]);
    const [vx,vy,vz]=c.map((value,i)=>value-a[i]);
    assert.ok(Math.hypot(uy*vz-uz*vy,uz*vx-ux*vz,ux*vy-uy*vx)>1e-10,id+" degenerate triangle");
    for (let i=0;i<3;i++) {
      const a=face[i], b=face[(i+1)%3];
      const edge=Math.min(a,b)+":"+Math.max(a,b);
      const list=edges.get(edge)??[];
      list.push(Math.sign(b-a));
      edges.set(edge,list);
      const adjacent=links.get(a)??new Set<number>();
      adjacent.add(b);
      links.set(a,adjacent);
    }
  }
  for (const pair of edges.values()) {
    assert.equal(pair.length,2,id+" boundary or non-manifold edge");
    assert.equal(pair[0]+pair[1],0,id+" inconsistent winding");
  }
  const reachable=new Set<number>();
  const queued=[faces[0][0]];
  while (queued.length) {
    const next=queued.pop()!;
    if (reachable.has(next)) continue;
    reachable.add(next);
    queued.push(...(links.get(next)??[]));
  }
  assert.equal(reachable.size,points.length,id+" disconnected surface");
  assert.ok(signedVolume({points,faces})>0,id+" volume");
}

test("all five presets produce the specified number of mounted solids and a closed assembly", () => {
  for (const preset of SOLID_PRESETS) {
    const model=buildSolid(solidPreset(preset.id));
    const wide=preset.id==="wide-open";
    assert.equal(model.blocks.length,wide?12:14);
    assert.deepEqual(model.counts,wide?{heel:3,midfoot:4,forefoot:5}:{heel:4,midfoot:4,forefoot:6});
    assert.equal(model.blocks.filter(b=>b.mount.yaw===12).length,preset.id==="angled-forefoot"?6:0);
    const load=makeSolidLoad(model,"uniform",defaultBlock(model));
    const parts=solidAssembly(model,load,0);
    assert.equal(parts.length,wide?18:20);
    assert.equal(parts.filter(part=>part.role==="rubber").length,1);
    parts.forEach(checkClosed);
    const {min,max}=meshBounds(parts.flatMap(part=>part.points));
    assert.equal(max[0]-min[0],280);
    assert.ok(Math.abs(max[1]-min[1]-105)<.00001);
    assert.equal(analyzeSolid(model,load,0).contact,null);
  }
});

test("straight blocks retain their original shared seating triangles at 0 mm, 4 mm and release", () => {
  for (const preset of SOLID_PRESETS.filter(item=>item.id!=="angled-forefoot")) {
    const model=buildSolid(solidPreset(preset.id));
    for (const kind of ["uniform","heel","forefoot"] as const) {
      const load=makeSolidLoad(model,kind,defaultBlock(model));
      const start=solidAssembly(model,load,0);
      for (const displacement of [0,4,0]) {
        const parts=solidAssembly(model,load,displacement);
        const lower=parts.find(part=>part.role==="lower")!;
        const upper=parts.find(part=>part.role==="upper")!;
        const bottomSet=new Set(lower.faces.map(face=>faceKey(lower.points,face)));
        const topSet=new Set(upper.faces.map(face=>faceKey(upper.points,face)));
        for (const part of parts.filter(part=>part.role==="block")) {
          let bottom=0, top=0;
          for (const face of part.faces) {
            const points=face.map(i=>part.points[i]);
            if (points.every(([x,,z])=>Math.abs(model.lower(x)-z)<1e-6)) {
              assert.ok(bottomSet.has(faceKey(part.points,face)),part.id+" bottom seat");
              bottom++;
            }
            if (points.every(([x,y,z])=>Math.abs(model.upper(x)-imposedOffset(load,displacement,x,y)-z)<1e-6)) {
              assert.ok(topSet.has(faceKey(part.points,face)),part.id+" top seat");
              top++;
            }
          }
          assert.ok(bottom>0 && top>0,part.id+" two seating faces");
          for (const [x,y] of part.points) {
            const station=model.yBounds(x);
            const block=model.blocks.find(b=>b.id===part.id)!;
            assert.ok(block.side==="lateral"?y<station.ys[3]:y>station.ys[5],part.id+" spine clearance");
            assert.ok(x>model.backEnd && x<model.frontEnd,part.id+" end-cap clearance");
          }
        }
        if (displacement===0) assert.deepEqual(parts,start);
      }
      const limit=analyzeSolid(model,load,4);
      const initial=solidResult(model,load,limit,0);
      const at4=solidResult(model,load,limit,4);
      assert.equal(at4.travel,4);
      assert.ok(at4.clearance.gap<initial.clearance.gap);
      assert.ok(at4.clearance.gap>0);
      if (kind!=="uniform") {
        const unchanged=model.blocks.find(block=>block.region===(kind==="heel"?"forefoot":"heel"))!.id;
        assert.equal(clearances(model,load,4).find(value=>value.id===unchanged)?.gap,
          clearances(model,load,0).find(value=>value.id===unchanged)?.gap);
      }
    }
  }
});

test("the narrow heel Block stops at its first 3D hole contact and retains the last clear pose", () => {
  const design=solidPreset("staggered");
  design.regions.heel.opening=13;
  const model=buildSolid(design);
  const block=model.blocks[0];
  for (const kind of ["sample","heel"] as const) {
    const load=makeSolidLoad(model,kind,block);
    const limit=analyzeSolid(model,load);
    assert.equal(limit.contact?.kind,"window");
    assert.deepEqual(limit.contact?.ids,[block.id]);
    assert.ok(limit.at>2.75 && limit.at<2.95);
    assert.ok(limit.at-limit.safe<.05);
    assert.equal(analyzeSolid(model,load,limit.safe).contact,null);
    assert.ok(analyzeSolid(model,load,limit.at).contact);
    assert.ok(limit.contact && Math.abs(limit.contact.point[0]-block.center[0])<2);
    assert.equal(solidResult(model,load,limit,4).travel,limit.safe);
    assert.equal(solidResult(model,load,limit,0).travel,0);
  }
});

test("failing pad spacing, outside seating, and closed initial windows identify a Block", () => {
  const design=solidPreset("staggered");
  assert.throws(()=>buildSolid({...design,perSide:9}),/L-H1 与 L-H2/);
  assert.throws(()=>buildSolid({...design,sole:{length:280,width:85,margin:15}}),/L-H1/);
  design.regions.heel={opening:10,rib:5,angle:34};
  assert.throws(()=>buildSolid(design),/L-H1.*初始孔壁/);
});

test("the fixture sample preserves the window, slices as a closed ring, and exports in mm", () => {
  const model=buildSolid(solidPreset("staggered")), block=model.blocks[0];
  const load=makeSolidLoad(model,"sample",block);
  const part=poseBlock(model,block,load,0,true).part;
  const sample=sampleSolid(model,block);
  checkClosed(sample);
  const bounds=meshBounds(sample.points);
  assert.deepEqual(bounds.min,[0,0,0]);
  assert.ok(Math.abs(bounds.max[2]-(block.flatTop-block.flatBottom))<.000001);
  const section=sectionMesh(part,block.center[1]+.0023);
  assert.ok(section.faces.length>12);
  const cutArea=section.faces.reduce((area,[a,b,c])=>{
    const [x,,z]=section.points[a], [px,,pz]=section.points[b], [qx,,qz]=section.points[c];
    return area+Math.abs((px-x)*(qz-z)-(pz-z)*(qx-x))/2;
  },0);
  assert.ok(cutArea>30 && cutArea < block.length*(block.flatTop-block.flatBottom)*.75);
  const exported=blockStl(sample);
  assert.equal(exported.match(/\bfacet normal /g)?.length,sample.faces.length);
  const fileVertices=exported.split("\n").filter(line=>line.includes("vertex ")).map(line=>
    line.trim().split(" ").slice(1).map(Number) as [number,number,number]);
  assert.deepEqual(meshBounds(fileVertices).max,bounds.max.map(n=>Number(n.toFixed(6))));
  const full=solidAssembly(model,makeSolidLoad(model,"uniform",block),4);
  const obj=solidObj(full,4);
  assert.equal(obj.split("\n").filter(line=>line.startsWith("o ")).length,20);
  assert.match(obj,/# units: mm\n# displacement: 4 mm/);
  assert.deepEqual(meshBounds(obj.split("\n").filter(line=>line.startsWith("v ")).map(line=>
    line.split(" ").slice(1).map(Number) as [number,number,number])).max.slice(0,2),[280,52.5]);
});

test("v3 saves the parameters, sample selection, baseline and load for reopen", () => {
  const design=solidPreset("thick-heel",{length:295,width:106,margin:5});
  design.regions.forefoot.rib=3.1;
  const scheme={design,baseline:solidPreset("thin-forefoot",design.sole),displacement:4,load:"forefoot" as const,selected:"L-F2"};
  const encoded=writeSolidScheme(scheme);
  assert.deepEqual(readWorkbenchScheme("\uFEFF"+encoded),{version:3,data:scheme});
  assert.throws(()=>readWorkbenchScheme(encoded.replace('"mm"','"cm"')),/Water Bomb/);
  assert.throws(()=>readWorkbenchScheme(encoded.replace('"forefoot",','"unspecified",')),/压缩工况/);
});

function faceAreaXY(points: Point3[]) {
  const [a,b,c]=points;
  return Math.abs((b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]))/2;
}

test("yaw refits the pad onto the loaded carrier and keeps both seats closed", () => {
  const design=solidPreset("angled-forefoot");
  design.blockYaw={"L-F1":-10};
  const model=buildSolid(design);
  const block=model.blocks.find(item=>item.id==="L-F1")!;
  assert.equal(block.mount.yaw,-10);
  assert.equal(model.blocks.find(item=>item.id==="L-F2")?.mount.yaw,12);
  const expected=block.mount.perimeter.reduce((sum,p,i,poly)=>{
    const q=poly[(i+1)%poly.length];
    return sum+p[0]*q[1]-q[0]*p[1];
  },0)/2;
  const load=makeSolidLoad(model,"forefoot",block);
  let rest: SolidPart|null=null;
  for (const travel of [0,4,0]) {
    const pose=poseBlock(model,block,load,travel).part;
    const surface=carrierPatch(block.facets,model.lower,(x,y)=>model.upper(x)-imposedOffset(load,travel,x,y));
    const areas=[0,0];
    for (const face of pose.faces) {
      const coords=face.map(i=>pose.points[i]);
      const hosts=coords.map(([x,y])=>seatAt(surface,x,y));
      for (const side of [0,1] as const) {
        if (!coords.every((point,i)=>Math.abs(point[2]-hosts[i][side])<1e-7)) continue;
        areas[side]+=faceAreaXY(coords);
        const mid=coords[0].map((_,axis)=>coords.reduce((sum,p)=>sum+p[axis],0)/3);
        assert.ok(Math.abs(mid[2]-seatAt(surface,mid[0],mid[1])[side])<1e-7);
      }
    }
    areas.forEach(area=>assert.ok(Math.abs(area-Math.abs(expected))<1e-5));
    checkClosed(pose);
    if (travel===0) {
      if (rest) assert.deepEqual(pose,rest);
      rest=pose;
    }
  }
  const sample=sampleSolid(model,block);
  checkClosed(sample);
  const stl=blockStl(sample);
  const edges=new Map<string,number>();
  const verts=stl.split("\n").filter(line=>line.includes("vertex ")).map(line=>line.trim().slice(7));
  for (let i=0;i<verts.length;i+=3) {
    assert.equal(new Set(verts.slice(i,i+3)).size,3);
    for (let j=0;j<3;j++) {
      const edge=[verts[i+j],verts[i+(j+1)%3]].sort().join("|");
      edges.set(edge,(edges.get(edge)??0)+1);
    }
  }
  assert.deepEqual([...new Set(edges.values())],[2]);
  const obj=solidObj(solidAssembly(model,load,4),4);
  assert.match(obj,/# displacement: 4 mm[\s\S]*\no L-F1\n/);
});

test("rotated hole contact limits travel and an unmountable rotation identifies its Block", () => {
  const design=solidPreset("staggered");
  design.regions.forefoot.opening=10;
  design.blockYaw={"L-F2":-10};
  const model=buildSolid(design);
  const block=model.blocks.find(item=>item.id==="L-F2")!;
  const load=makeSolidLoad(model,"sample",block);
  const result=analyzeSolid(model,load,4);
  assert.deepEqual(result.contact?.ids,["L-F2"]);
  assert.equal(result.contact?.kind,"window");
  assert.ok(result.at-result.safe<.05 && result.at>3.7 && result.at<3.9);
  assert.equal(analyzeSolid(model,load,result.safe).contact,null);
  checkClosed(poseBlock(model,block,load,result.safe,true).part);

  const rejected=solidPreset("angled-forefoot");
  assert.throws(()=>buildSolid({...rejected,blockYaw:{"M-F1":20}}),/M-F1.*无法装配/);
  const restored=buildSolid(rejected);
  assert.equal(restored.blocks.find(item=>item.id==="M-F1")?.mount.yaw,12);
  assert.ok(restored.blocks.every(item=>item.mount.inset<=6));
});

test("project JSON round-trips the independent drafts and old solids inherit zero yaw", () => {
  const state=newProject();
  state.activeStage="crease";
  state.crease.design.sole.length=294;
  state.crease.mode="unit";
  state.crease.fraction=.63;
  state.crease.selected="F-11";
  state.crease.baseline={...state.crease.design};
  state.solid.design=solidPreset("angled-forefoot");
  state.solid.design.blockYaw={"L-F1":-10};
  state.solid.selected="L-F1";
  state.solid.load="forefoot";
  state.solid.displacement=4;
  state.solid.mode="press";
  state.solid.presentation="section";
  assert.deepEqual(readWorkbenchScheme(writeWorkbenchProject(state)),{version:4,data:state});
  const historic=JSON.parse(writeSolidScheme(newProject().solid));
  delete historic.design.blockYaw;
  for (const region of Object.values(historic.design.regions) as {yaw?:number}[]) delete region.yaw;
  const previous=readWorkbenchScheme(JSON.stringify(historic));
  assert.equal(previous.version,3);
  if (previous.version===3) {
    assert.ok(buildSolid(previous.data.design).blocks.every(block=>block.mount.yaw===0));
  }
});
