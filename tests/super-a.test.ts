import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  attachSuperA, canAttachSuperA, cmfMaterialsCsv, newCmfProject,
  readCmfManifest, readCmfProject, writeCmfProject,
} from "../src/cmf/cmfProject.ts";
import { GH_TRACES, WATERBOMB_TRACES, findTrace, journeyDraftKey, locateJourney } from "../src/journey/journeyData.ts";

const folder = new URL("../src/cmf/assets/", import.meta.url);
function asset(name: string) {
  const manifest = readCmfManifest(JSON.parse(readFileSync(new URL(name + ".json", folder), "utf8")));
  const glb = readFileSync(new URL(manifest.file, folder));
  return { manifest, glb, glbBase64: glb.toString("base64") };
}

function glbChunks(file: Buffer) {
  const length = file.readUInt32LE(12);
  return { json: JSON.parse(file.subarray(20, 20 + length).toString("utf8")), binary: file.subarray(28 + length) };
}

const sole = asset("water-bomb-gh-v4-rest");
const whole = asset("super-a-whole-01");

test("the whole-shoe GLB retains the original three sole nodes and geometry buffers", () => {
  const before = glbChunks(sole.glb), after = glbChunks(whole.glb);
  assert.deepEqual(after.json.nodes.slice(0, 3), before.json.nodes);
  assert.deepEqual(after.json.meshes.slice(0, 3), before.json.meshes);
  assert.deepEqual(after.json.accessors.slice(0, before.json.accessors.length), before.json.accessors);
  assert.ok(after.binary.subarray(0, before.binary.length).equals(before.binary));
  assert.equal(createHash("sha256").update(whole.glb).digest("hex"), whole.manifest.sha256);
  assert.equal(whole.manifest.assembly?.soleSha256, sole.manifest.sha256);
  assert.equal(whole.manifest.regions.length, 10);
  const { length, width, height } = whole.manifest.dimensionsMm;
  assert.deepEqual([length, width], [280, 105]);
  assert.ok(height > 80 && height < 110);
  const upper = after.json.meshes.slice(3);
  assert.ok(upper.every((mesh: { primitives: { attributes: Record<string, number> }[] }) =>
    mesh.primitives.every(primitive => primitive.attributes.TEXCOORD_0 >= 0 && primitive.attributes.TEXCOORD_1 >= 0)));
  assert.ok(after.json.images.every((image: { bufferView?: number; uri?: string }) =>
    image.bufferView !== undefined && image.uri === undefined));
});

test("whole-shoe projects round-trip independent knit, film and print settings", () => {
  const project = newCmfProject({ manifest: whole.manifest, glbBase64: whole.glbBase64 });
  const a = project.variants.A.assignments["upper.vamp"];
  const b = structuredClone(project.variants.B.assignments["upper.vamp"]);
  a.color = "#1a6b70";
  a.material = "denseKnit";
  a.knit = { directionDeg: 31, relief: 0.8 };
  a.film = { enabled: true, tint: "#aacccc", strength: 0.6, gloss: 0.8 };
  a.print = { enabled: false, color: "#314547", gloss: 0.61, relief: 0.42 };
  project.view = "upperDetail";
  const saved = readCmfProject(JSON.parse(writeCmfProject(project)));
  assert.deepEqual(saved, project);
  assert.deepEqual(saved.variants.B.assignments["upper.vamp"], b);
  const csv = cmfMaterialsCsv(saved);
  assert.equal(csv.trim().split("\r\n").length, 21);
  assert.ok(csv.includes('"覆膜光泽","胶印","胶印颜色_sRGB"'));
  assert.ok(csv.includes('"31","0.8","启用","#aacccc","0.6","0.8","关闭","#314547","0.61","0.42"'));
});

test("the SUPER A attachment copies matching legacy recipes without altering the original project", () => {
  const old = newCmfProject(sole);
  old.variants.B.assignments["outsole.rubber"].sampleId = "SOLE-42";
  old.variants.A.assignments["midsole.window"].color = "#343456";
  old.variants.A.name = "旧鞋底提案 A";
  const saved = JSON.parse(writeCmfProject(old));
  assert.ok(canAttachSuperA(old, whole));
  const attached = attachSuperA(old, whole);
  assert.equal(attached.version, 2);
  assert.equal(attached.variants.A.name, old.variants.A.name);
  assert.deepEqual(attached.variants.A.assignments["midsole.window"], old.variants.A.assignments["midsole.window"]);
  assert.deepEqual(attached.variants.B.assignments["outsole.rubber"], old.variants.B.assignments["outsole.rubber"]);
  assert.ok(attached.variants.A.assignments["upper.vamp"].knit);
  assert.deepEqual(JSON.parse(writeCmfProject(old)), saved);
  const incompatible = { ...old, asset: { ...sole, manifest: { ...sole.manifest, sha256: "0".repeat(64) } } };
  assert.equal(canAttachSuperA(incompatible, whole), false);
  assert.throws(() => attachSuperA(incompatible, whole), /装配边界不一致/);
});


test("Waterbomb shoe assembly preserves the six regions from the new GH master", () => {
  const wbSole = asset("gh-super-a-wb-01");
  const wbWhole = asset("super-a-waterbomb-01");
  const before = glbChunks(wbSole.glb), after = glbChunks(wbWhole.glb);
  const count = wbSole.manifest.regions.length;
  assert.equal(count, 6);
  assert.deepEqual(after.json.nodes.slice(0, count), before.json.nodes);
  assert.deepEqual(after.json.meshes.slice(0, count), before.json.meshes);
  assert.deepEqual(after.json.accessors.slice(0, before.json.accessors.length), before.json.accessors);
  assert.ok(after.binary.subarray(0, before.binary.length).equals(before.binary));
  assert.equal(createHash("sha256").update(wbWhole.glb).digest("hex"), wbWhole.manifest.sha256);
  assert.equal(wbWhole.manifest.assembly?.soleSha256, wbSole.manifest.sha256);
  assert.ok(wbWhole.manifest.regions.some(region => region.id === "midsole.bridge"));
  assert.ok(wbWhole.manifest.regions.some(region => region.id === "midsole.heel"));
  assert.deepEqual(wbWhole.manifest.dimensionsMm, { length: 280, width: 105, height: 116.1189 });
});

test("Waterbomb and v4 projects only attach the shoe upper for their own sole", () => {
  const wbWhole = asset("super-a-waterbomb-01");
  const wbBare = newCmfProject(asset("gh-super-a-wb-01"));
  const previous = newCmfProject(sole);
  wbBare.variants.B.assignments["midsole.heel"].sampleId = "WB-FOAM-24";
  const attached = attachSuperA(wbBare, wbWhole);
  assert.equal(attached.variants.B.assignments["midsole.heel"].sampleId, "WB-FOAM-24");
  assert.equal(attached.variants.A.assignments["midsole.heel"].color, "#81adc7");
  assert.equal(attached.view, "lateral");
  assert.equal(cmfMaterialsCsv(attached).trim().split("\r\n").length, 27);
  assert.equal(canAttachSuperA(wbBare, whole), false);
  assert.equal(canAttachSuperA(previous, wbWhole), false);
  assert.equal(canAttachSuperA(previous, whole), true);
});

const foldRevisions = [
  ["gh-super-a-wb-02", "super-a-waterbomb-02"],
  ["gh-super-a-miura-01", "super-a-miura-01"],
  ["gh-super-a-yoshimura-01", "super-a-yoshimura-01"],
] as const;

test("the three fold families and wider waist retain their GH sole and identical upper buffers", () => {
  const original = asset("super-a-waterbomb-01");
  const originalChunks = glbChunks(original.glb);

  function upperBytes(assembly: ReturnType<typeof glbChunks>, soleNodeCount: number) {
    const { json, binary } = assembly;
    const types: Record<number, number> = { 5123: 2, 5125: 4, 5126: 4 };
    const sizes: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3 };
    const accessorBytes = (index: number) => {
      const accessor = json.accessors[index];
      const view = json.bufferViews[accessor.bufferView];
      const start = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
      const length = accessor.count * sizes[accessor.type] * types[accessor.componentType];
      assert.ok(length > 0);
      return binary.subarray(start, start + length);
    };
    return json.nodes.slice(soleNodeCount).map((node: { name: string; mesh: number }) => {
      const mesh = json.meshes[node.mesh].primitives[0];
      return { name: node.name, indices: accessorBytes(mesh.indices),
        attributes: Object.values(mesh.attributes as Record<string, number>).map(accessorBytes) };
    });
  }

  const soleHashes = new Set<string>();
  for (const [sourceId, assemblyId] of [...foldRevisions, ["gh-super-a-wb-02-h112", "super-a-waterbomb-02-h112"]]) {
    const native = asset(sourceId), assembled = asset(assemblyId);
    const before = glbChunks(native.glb), after = glbChunks(assembled.glb);
    const count = native.manifest.regions.length;
    assert.equal(count, 6);
    assert.equal(assembled.manifest.regions.length, 13);
    assert.ok(assembled.manifest.regions.some(region => region.id === "midsole.folds"));
    assert.deepEqual(after.json.nodes.slice(0, count), before.json.nodes);
    assert.deepEqual(after.json.meshes.slice(0, count), before.json.meshes);
    assert.ok(after.binary.subarray(0, before.binary.length).equals(before.binary));
    assert.equal(assembled.manifest.assembly?.soleSha256, native.manifest.sha256);
    assert.equal(assembled.manifest.assembly?.upperRevision, original.manifest.assembly?.upperRevision);
    assert.deepEqual(assembled.manifest.dimensionsMm, original.manifest.dimensionsMm);
    assert.deepEqual(upperBytes(after, count), upperBytes(originalChunks, count));
    soleHashes.add(native.manifest.sha256);
  }
  assert.equal(soleHashes.size, 4);
});

test("fold-specific A/B presets and attachments preserve the saved geometry", () => {
  const assemblies = foldRevisions.map(([, id]) => asset(id));
  for (const [index, [sourceId]] of foldRevisions.entries()) {
    const native = newCmfProject(asset(sourceId));
    const assembled = assemblies[index];
    const project = newCmfProject(assembled);
    assert.equal(project.variants.A.assignments["midsole.folds"].color, ["#81adc7", "#89bcb0", "#e5a480"][index]);
    assert.ok(canAttachSuperA(native, assembled));
    assert.ok(assemblies.every((other, i) => i === index || !canAttachSuperA(native, other)));
    native.variants.B.assignments["midsole.folds"].sampleId = "FOAM-SWATCH";
    const attached = attachSuperA(native, assembled);
    assert.equal(attached.variants.B.assignments["midsole.folds"].sampleId, "FOAM-SWATCH");
    assert.equal(readCmfProject(JSON.parse(writeCmfProject(attached))).asset.manifest.revision, assembled.manifest.revision);
    assert.equal(cmfMaterialsCsv(attached).trim().split("\r\n").length, 27);
  }
});

test("GH trace spans are bound to the actual nodes and named parts of all four GLBs", () => {
  for (const trace of GH_TRACES) {
    const native = asset(trace.soleRevision);
    const full = asset(trace.revision);
    assert.equal(findTrace(full.manifest), trace);
    assert.equal(createHash("sha256").update(full.glb).digest("hex"), trace.sha256);
    assert.equal(createHash("sha256").update(native.glb).digest("hex"), trace.soleSha256);
    const { json } = glbChunks(native.glb);
    const mapping = JSON.parse(readFileSync(new URL(trace.soleRevision + ".json", folder), "utf8"));
    const endByNode = new Map<string, number>();
    assert.deepEqual(new Set(trace.ranges.map(range => range.part)), new Set(trace.feature.parts));
    assert.ok(full.manifest.regions.some(region => region.id === trace.feature.editorRegion));
    for (const range of trace.ranges) {
      const region = mapping.regions.find((region: { id: string }) => region.id === range.region);
      assert.equal(region.sourceParts[range.part], range.count);
      assert.ok(region.nodes.includes(range.node));
      const node = json.nodes.find((node: { name: string }) => node.name === range.node);
      const primitive = json.meshes[node.mesh].primitives[0];
      assert.equal(primitive.indices, undefined);
      assert.ok(range.start >= (endByNode.get(range.node) ?? 0));
      const end = range.start + range.count;
      assert.ok(end * 3 <= json.accessors[primitive.attributes.POSITION].count);
      endByNode.set(range.node, end);
    }
  }
});

test("the two GH window readings can be recovered from the exported triangles at the same station", () => {
  const [baseline, wide] = WATERBOMB_TRACES;
  assert.deepEqual(wide.rim, baseline.rim);
  assert.notEqual(wide.soleSha256, baseline.soleSha256);
  for (const trace of [baseline, wide]) {
    const { json, binary } = glbChunks(asset(trace.soleRevision).glb);
    const probe = trace.measurement!;
    const x = probe.xMm / 1000, z = -probe.yMm / 1000;
    const heights = (part: string) => trace.ranges.filter(range => range.part === part).flatMap(range => {
      const node = json.nodes.find((node: { name: string }) => node.name === range.node);
      const accessor = json.accessors[json.meshes[node.mesh].primitives[0].attributes.POSITION];
      const start = (json.bufferViews[accessor.bufferView].byteOffset ?? 0) + (accessor.byteOffset ?? 0);
      const intersections: number[] = [];
      for (let face = range.start; face < range.start + range.count; face++) {
        const vertex = (corner: number) => [0, 1, 2].map(axis => binary.readFloatLE(start + face * 36 + corner * 12 + axis * 4));
        const [ax, ay, az] = vertex(0), [bx, by, bz] = vertex(1), [cx, cy, cz] = vertex(2);
        const determinant = (bx - ax) * (cz - az) - (cx - ax) * (bz - az);
        if (Math.abs(determinant) < 1e-12) continue;
        const u = ((x - ax) * (cz - az) - (cx - ax) * (z - az)) / determinant;
        const v = ((bx - ax) * (z - az) - (x - ax) * (bz - az)) / determinant;
        if (u >= -1e-7 && v >= -1e-7 && u + v <= 1 + 1e-7) {
          intersections.push(1000 * (ay + u * (by - ay) + v * (cy - ay)));
        }
      }
      return intersections;
    });
    assert.ok(Math.abs(Math.min(...heights("W01")) - probe.upperMm) < 0.002);
    assert.ok(Math.abs(Math.max(...heights("W02")) - probe.lowerMm) < 0.002);
  }
  assert.ok(Math.abs(wide.measurement!.clearanceMm - baseline.measurement!.clearanceMm - 0.54381) < 0.002);
});

test("linked projects retain the embedded wide GLB, step and both recipes", () => {
  const nominal = asset("super-a-waterbomb-02");
  const wide = asset("super-a-waterbomb-02-h112");
  const project = newCmfProject(nominal);
  project.variants.A.assignments["upper.vamp"].knit = { directionDeg: 39, relief: 0.8 };
  project.variants.B.assignments["upper.heel"].print!.enabled = false;
  assert.equal(journeyDraftKey(nominal), journeyDraftKey(wide));
  assert.notEqual(journeyDraftKey(wide), journeyDraftKey(asset("super-a-waterbomb-01")));
  const linked = locateJourney({ ...project, asset: wide }, "solid");
  const saved = readCmfProject(JSON.parse(writeCmfProject(linked)));
  assert.deepEqual(saved.journey, { fold: "waterbomb", feature: "heel-waist", step: "solid", editing: false });
  assert.equal(saved.asset.glbBase64, wide.glbBase64);
  assert.equal(saved.asset.manifest.sha256, wide.manifest.sha256);
  assert.deepEqual(saved.variants, project.variants);
  assert.equal(readCmfProject(JSON.parse(writeCmfProject(project))).journey, undefined);
});
