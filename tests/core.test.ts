import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_CELL, DEFAULT_DESIGN, REGIONS, cellHeight, maxFold, type Cell, type Point3 } from "../src/design.ts";
import { buildLayout, classify, fitsOutline } from "../src/layout.ts";
import { analyzeMotion, poseCells } from "../src/simulation.ts";
import { FACES, moduleVertices, movementFootprint } from "../src/waterbomb.ts";
import { creaseSvg, readScheme, soleObj, writeScheme } from "../src/files.ts";

const distance = (a: Point3, b: Point3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

test("the six rigid faces retain their edge lengths throughout the branch", () => {
  for (const height of [14, 24, 30, 44]) {
    for (const width of [14, 24, 40]) {
      const flat = moduleVertices(height, width, 0);
      for (let t = 0; t <= 1; t += .025) {
        const angle = t * maxFold({ height, width });
        const pts = moduleVertices(height, width, angle);
        assert.equal(Math.min(...pts.map(p => p[2])), 0);
        assert.ok(Math.abs(pts[1][2] - cellHeight(height, angle)) < .00001);
        for (const [a, b, c] of FACES) {
          for (const [p, q] of [[a, b], [b, c], [c, a]]) {
            assert.ok(Math.abs(distance(pts[p], pts[q]) - distance(flat[p], flat[q])) < .01);
          }
        }
      }
    }
  }
  assert.equal(cellHeight(30, 55).toFixed(2), "26.61");
});

test("the default layout fits the full movement footprints and edits one zone independently", () => {
  const layout = buildLayout(DEFAULT_DESIGN);
  assert.deepEqual(layout, buildLayout(DEFAULT_DESIGN));
  for (const region of REGIONS) {
    assert.ok(layout.counts[region] > 0);
    assert.ok(layout.density[region] > 0);
  }
  for (const cell of layout.cells) {
    assert.equal(classify(cell.center[0], 280), cell.region);
    assert.ok(fitsOutline(movementFootprint(cell), layout.outline, 4));
  }
  const next = buildLayout({
    ...DEFAULT_DESIGN,
    regions: { ...DEFAULT_DESIGN.regions,
      forefoot: { ...DEFAULT_CELL, pitchX: 35, rotation: 12, pattern: "staggered" } },
  });
  assert.notEqual(next.counts.forefoot, layout.counts.forefoot);
  assert.deepEqual(next.cells.filter(c => c.region !== "forefoot"), layout.cells.filter(c => c.region !== "forefoot"));
  const motion = analyzeMotion(layout.cells);
  assert.equal(motion.limit.kind, "fold");
  assert.ok(motion.maxStroke > 8.5);
});

function facing(spacing: number): Cell[] {
  return [
    { id: "A", region: "forefoot", center: [0, 0], settings: DEFAULT_CELL },
    { id: "B", region: "forefoot", center: [spacing, 0], settings: { ...DEFAULT_CELL, rotation: 180 } },
  ];
}

test("facing modules 18 mm apart first touch within 0.05 mm of 2.61 mm", () => {
  const cells = facing(18);
  const report = analyzeMotion(cells);
  assert.equal(report.limit.kind, "contact");
  assert.ok(report.limit.at >= 2.6102 && Math.abs(report.limit.at - 2.61) < .05);
  assert.ok(report.maxStroke < report.limit.at);
  assert.deepEqual(report.limit.cellIds, ["A", "B"]);
  assert.equal(poseCells(cells, 0)[0].fold, DEFAULT_CELL.fold);
  assert.ok(poseCells(cells, 2)[0].fold > DEFAULT_CELL.fold);
  assert.equal(analyzeMotion(facing(10)).limit.kind, "initial");
  assert.equal(analyzeMotion([]).limit.kind, "empty");
});

test("a short module stays at its own starting angle until the platen reaches it", () => {
  const [first, second] = facing(80);
  second.settings = { ...second.settings, height: 25 };
  const poses = poseCells([first, second], 1);
  assert.equal(poses[0].engaged, true);
  assert.equal(poses[1].engaged, false);
  assert.equal(poses[1].fold, 55);
  assert.equal(poseCells([first, second], 4.5)[1].engaged, true);
});

test("schemes round trip and exports preserve dimensions in millimetres", () => {
  const scheme = { design: DEFAULT_DESIGN, displacement: 1.25, baseline: DEFAULT_DESIGN };
  assert.deepEqual(readScheme(writeScheme(scheme)), scheme);
  assert.throws(() => readScheme(writeScheme({
    ...scheme, design: { ...DEFAULT_DESIGN, sole: { ...DEFAULT_DESIGN.sole, width: 500 } },
  })), /鞋底宽度/);
  const svg = creaseSvg(DEFAULT_CELL);
  assert.match(svg, /width="24mm" height="30mm"/);
  assert.equal((svg.match(/stroke="#ff0000"/g) ?? []).length, 2);
  assert.equal((svg.match(/stroke="#0000ff"/g) ?? []).length, 4);
  const { cells, outline } = buildLayout(DEFAULT_DESIGN);
  const obj = soleObj(outline, poseCells(cells, 1.25), 1.25);
  const points = obj.split("\n").filter(row => row.startsWith("v ")).map(row => row.slice(2).split(" ").map(Number));
  assert.equal(points.length, outline.length * 2 + cells.length * 7);
  assert.equal(Math.max(...points.map(p => p[0])) - Math.min(...points.map(p => p[0])), 280);
  assert.equal(Math.max(...points.map(p => p[1])) - Math.min(...points.map(p => p[1])), 105);
  assert.ok(Math.abs(Math.max(...points.map(p => p[2])) - (cellHeight(30, 55) - 1.25)) < 1e-5);
});
