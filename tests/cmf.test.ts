import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { Box3, Mesh, Vector3 } from "three";
import { disposeAssetScene, loadCmfScene } from "../src/cmf/cmfAsset.ts";
import {
  cmfMaterialsCsv, newCmfProject, readCmfManifest, readCmfProject, writeCmfProject,
} from "../src/cmf/cmfProject.ts";

const folder = new URL("../src/cmf/assets/", import.meta.url);
const manifest = readCmfManifest(JSON.parse(readFileSync(new URL("water-bomb-gh-v4-rest.json", folder), "utf8")));
const asset = { manifest, glbBase64: readFileSync(new URL(manifest.file, folder), "base64") };

test("the Grasshopper GLB has the published dimensions, orientation, UVs and three mapped regions", async () => {
  const scene = await loadCmfScene(asset);
  try {
    assert.deepEqual(manifest.orientation, { unit: "m", up: "+Y", toe: "+X", lateral: "+Z" });
    const size = new Box3().setFromObject(scene).getSize(new Vector3());
    assert.deepEqual([size.x, size.z, size.y].map(value => Number((1000 * value).toFixed(3))), [280, 105, 34.2]);
    const regions: string[] = [];
    scene.traverse(node => {
      if (!(node instanceof Mesh)) return;
      regions.push(node.userData.cmfRegion);
      assert.equal(node.geometry.getAttribute("uv").count, node.geometry.getAttribute("position").count);
    });
    assert.deepEqual(regions.sort(), ["midsole.shell", "midsole.window", "outsole.rubber"]);
  } finally {
    disposeAssetScene(scene);
  }
});

test("an asset with mismatched dimensions or hash is rejected before review", async () => {
  const wrongSize = { ...manifest, dimensionsMm: { ...manifest.dimensionsMm, width: 99 } };
  await assert.rejects(loadCmfScene({ ...asset, manifest: wrongSize }), /长、宽或高/);
  await assert.rejects(loadCmfScene({ ...asset, manifest: { ...manifest, sha256: "0".repeat(64) } }), /校验值/);
});

test("CMF snapshots retain the GLB and independent recipes, and the CSV matches the saved assignments", () => {
  const project = newCmfProject(asset);
  const opening = project.variants.A.assignments["midsole.window"];
  opening.color = "#18465a";
  opening.material = "weave";
  opening.process = '试样 "哑光", 局部织纹';
  opening.sampleId = "=SAMPLE";
  project.view = "medial";
  const reopened = readCmfProject(JSON.parse(writeCmfProject(project)));
  assert.deepEqual(reopened, project);
  assert.notEqual(reopened.variants.B.assignments["midsole.window"].color, opening.color);
  const csv = cmfMaterialsCsv(reopened);
  assert.equal(csv.trim().split("\r\n").length, 7);
  assert.ok(csv.includes('"#18465a","斜纹织物"'));
  assert.ok(csv.includes('"试样 ""哑光"", 局部织纹"'));
  assert.ok(csv.includes("\"'=SAMPLE\""));

  delete reopened.variants.B.assignments["midsole.window"];
  assert.throws(() => readCmfProject(reopened), /与几何分区不匹配/);
});

