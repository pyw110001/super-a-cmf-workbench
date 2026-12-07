import test from "node:test";
import assert from "node:assert/strict";
import { REGIONS, DEFAULT_DESIGN, type Point3 } from "../src/design.ts";
import { connectedMaxAngle, makePreset, PRESETS } from "../src/connectedDesign.ts";
import { buildSheet, edgeOutlineStatus, firstOutlineCrossing, sheetAngles, sheetPose, type Sheet } from "../src/connected.ts";
import { connectedFold, connectedObj, connectedSvg, readWorkbenchScheme, writeConnectedScheme } from "../src/connectedFiles.ts";
import { writeScheme } from "../src/files.ts";

function connectedFaceCount(sheet: Sheet) {
  const graph=sheet.faces.map(()=>[] as number[]);
  for (const { faces } of sheet.edges) {
    assert.ok(faces.length===1 || faces.length===2);
    if (faces.length===2) {
      graph[faces[0]].push(faces[1]);
      graph[faces[1]].push(faces[0]);
    }
  }
  const seen=new Set([0]), left=[0];
  while (left.length) {
    for (const n of graph[left.pop()!]) {
      if (!seen.has(n)) { seen.add(n); left.push(n); }
    }
  }
  return seen.size;
}

const distance=(a:Point3,b:Point3)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);

test("all three templates fill the inset and form one shared-edge component",()=>{
  for (const preset of PRESETS) {
    const sheet=buildSheet(makePreset(preset.id));
    assert.ok(sheet.coverage.total>=.95);
    assert.ok(REGIONS.every(zone=>sheet.coverage[zone]>=.90));
    assert.equal(connectedFaceCount(sheet),sheet.faces.length);
    const degrees = new Map<number,number>();
    for (const edge of sheet.edges.filter(e=>e.assignment==="B")) {
      for (const id of edge.vertices) degrees.set(id,(degrees.get(id)??0)+1);
    }
    assert.ok([...degrees.values()].every(degree=>degree===2));
    assert.equal(new Set(sheet.faces.flatMap(f=>[...f.vertices])).size-sheet.edges.length+sheet.faces.length,1);
  }
});

test("density presets introduce extra cells in their target region",()=>{
  const uniform=buildSheet(makePreset("uniform"));
  const fore=buildSheet(makePreset("forefoot-dense"));
  const heel=buildSheet(makePreset("heel-dense"));
  assert.ok(fore.counts.forefoot>uniform.counts.forefoot);
  assert.ok(heel.counts.heel>uniform.counts.heel);
  assert.equal(fore.counts.heel,uniform.counts.heel);
  assert.equal(heel.counts.forefoot,uniform.counts.forefoot);
});

test("cropped mesh retains the edge lengths at assembly, 4 mm, and release",()=>{
  for (const preset of PRESETS) {
    const sheet=buildSheet(makePreset(preset.id));
    const original=sheetPose(sheet,0), pressed=sheetPose(sheet,4), released=sheetPose(sheet,0);
    assert.ok(Math.abs(original.height-pressed.height-4)<1e-8);
    assert.deepEqual(released.points,original.points);
    for (const { vertices:[a,b] } of sheet.edges) {
      const base=distance(sheet.flat[a],sheet.flat[b]);
      assert.ok(Math.abs(base-distance(original.points[a],original.points[b]))<.01);
      assert.ok(Math.abs(base-distance(pressed.points[a],pressed.points[b]))<.01);
    }
    const crossing=firstOutlineCrossing(sheet);
    assert.ok(crossing!==null && crossing>0 && crossing<4);
    assert.equal(edgeOutlineStatus(sheet,original.points).length,0);
    assert.equal(edgeOutlineStatus(sheet,sheetPose(sheet,crossing-.01).points).length,0);
    assert.ok(edgeOutlineStatus(sheet,pressed.points).length>0);
  }
});

test("flat and strongly folded narrow rotated outlines stay finite and connected",()=>{
  const design={...makePreset("heel-dense",{length:230,width:85,margin:15}),rotation:45,unitLength:22,unitWidth:20,
    density:{heel:30,midfoot:30,forefoot:30}};
  for (const angle of [0,connectedMaxAngle(design)]) {
    const sheet=buildSheet({...design,angle});
    assert.equal(connectedFaceCount(sheet),sheet.faces.length);
    const pose=sheetPose(sheet,sheet.initialHeight);
    assert.equal(pose.height,0);
    assert.ok(pose.points.every(p=>p.every(Number.isFinite)));
  }
});

test("version 2 and legacy schemes and millimetre exports round trip",()=>{
  const design=makePreset("forefoot-dense");
  const scheme={design,baseline:makePreset("uniform"),displacement:4};
  assert.deepEqual(readWorkbenchScheme(writeConnectedScheme(scheme)),{version:2,data:scheme});
  const legacy={design:DEFAULT_DESIGN,baseline:null,displacement:1.25};
  assert.deepEqual(readWorkbenchScheme(writeScheme(legacy)),{version:1,data:legacy});
  assert.throws(()=>readWorkbenchScheme(writeConnectedScheme({...scheme,design:{...design,angle:180}})),/参考折角/);

  const sheet=buildSheet(design);
  const fold=JSON.parse(connectedFold(sheet));
  assert.equal(fold.frame_unit,"mm");
  assert.equal(fold.vertices_coords.length,sheet.flat.length);
  assert.equal(fold.faces_vertices.length,sheet.faces.length);
  const angles=sheetAngles(sheet,sheet.initialParameter);
  assert.ok(sheet.edges.some((edge,i)=>edge.assignment==="M" && angles[i]<0));
  assert.ok(sheet.edges.some((edge,i)=>edge.assignment==="V" && angles[i]>0));
  assert.match(connectedSvg(sheet),/width="[0-9.]+mm" height="[0-9.]+mm"/);
  const obj=connectedObj(sheet,sheetPose(sheet,4).points,4);
  assert.match(obj,/^o water_bomb_connected_core$/m);
  assert.equal((obj.match(/^o /gm)??[]).length,2);
  const all=obj.split("\n").filter(row=>row.startsWith("v ")).map(row=>row.slice(2).split(" ").map(Number));
  assert.equal(all.length,sheet.flat.length+sheet.outline.length*2);
  assert.ok(Math.abs(Math.max(...all.map(p=>p[2]))-(sheet.initialHeight-4))<1e-6);
});
