import { ShapeUtils, Vector2 } from "three";
import { CELL_RANGES, REGIONS, SOLE_RANGES, maxFold, type CellSettings, type Design, type Point2, type Point3 } from "./design.ts";
import type { CellPose } from "./simulation.ts";
import { BASE_DEPTH, BOUNDARY, FACES, MOUNTAINS, VALLEYS, blankPoints } from "./waterbomb.ts";

export interface Scheme {
  design: Design;
  baseline: Design | null;
  displacement: number;
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("方案缺少所需的参数。");
  return value as Record<string, unknown>;
}

function numberIn(value: unknown, range: readonly [number, number], label: string) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < range[0] || value > range[1]) {
    throw new Error(label + "应在 " + range[0] + " 至 " + range[1] + " 之间。");
  }
  return value;
}

function decodeDesign(value: unknown): Design {
  const data = object(value);
  const sole = object(data.sole);
  const regions = object(data.regions);
  const parsedRegions = {} as Design["regions"];
  for (const region of REGIONS) {
    const entry = object(regions[region]);
    const height = numberIn(entry.height, CELL_RANGES.height, "单元展开高度");
    const width = numberIn(entry.width, CELL_RANGES.width, "单元展开宽度");
    const pattern = entry.pattern;
    if (pattern !== "aligned" && pattern !== "staggered") throw new Error("方案包含未知的排列方式。");
    parsedRegions[region] = {
      height, width,
      fold: numberIn(entry.fold, [0, maxFold({ height, width })], "初始山折角"),
      rotation: numberIn(entry.rotation, CELL_RANGES.rotation, "旋转方向"),
      pitchX: numberIn(entry.pitchX, CELL_RANGES.pitchX, "纵向中心距"),
      pitchY: numberIn(entry.pitchY, CELL_RANGES.pitchY, "横向中心距"),
      pattern,
    };
  }
  return {
    sole: {
      length: numberIn(sole.length, SOLE_RANGES.length, "鞋底长度"),
      width: numberIn(sole.width, SOLE_RANGES.width, "鞋底宽度"),
      margin: numberIn(sole.margin, SOLE_RANGES.margin, "边缘留量"),
    },
    regions: parsedRegions,
  };
}

export function readScheme(source: string): Scheme {
  let value: unknown;
  try {
    value = JSON.parse(source.replace(/^\uFEFF/, ""));
  } catch {
    throw new Error("请选择从工作台保存的 JSON 方案。");
  }
  const data = object(value);
  if (data.format !== "water-bomb-sole" || data.version !== 1 || data.units !== "mm") {
    throw new Error("请选择版本 1、以毫米为单位的 Water Bomb 方案。");
  }
  return {
    design: decodeDesign(data.design),
    baseline: data.baseline == null ? null : decodeDesign(data.baseline),
    displacement: numberIn(data.displacement, [0, CELL_RANGES.height[1]], "压板位移"),
  };
}

export function writeScheme(scheme: Scheme) {
  return JSON.stringify({ format: "water-bomb-sole", version: 1, units: "mm", ...scheme }, null, 2) + "\n";
}

export function creaseDiagram({ height, width }: Pick<CellSettings, "height" | "width">): Point2[] {
  return blankPoints(height, width).map(([x, y]) => [width / 2 + y, height / 2 - x]);
}

export function creaseSvg(settings: CellSettings) {
  const { height, width } = settings;
  const points = creaseDiagram(settings);
  const lines = (edges: ReadonlyArray<readonly [number, number]>, color: string) =>
    edges.map(([a, b]) => {
      const p = points[a], q = points[b];
      return '<line x1="' + p[0] + '" y1="' + p[1] + '" x2="' + q[0] + '" y2="' + q[1] +
        '" stroke="' + color + '"/>';
    }).join("\n");
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + 'mm" height="' + height +
      'mm" viewBox="0 0 ' + width + ' ' + height + '" overflow="visible">',
    '<title>Water Bomb · 六折痕单元</title>',
    '<desc>Unit: millimetres. Red: mountain. Blue: valley. Black: boundary.</desc>',
    '<g fill="none" stroke-width="0.22">',
    lines(BOUNDARY, "#000000"), lines(MOUNTAINS, "#ff0000"), lines(VALLEYS, "#0000ff"),
    '</g>', '</svg>', '',
  ].join("\n");
}

export function soleObj(outline: Point2[], poses: CellPose[], displacement: number) {
  const rows = [
    "# Water Bomb sole | units: mm | z up",
    "# Platen displacement: " + displacement.toFixed(4) + " mm",
    "# Concept plate and zero-thickness module surfaces",
    "o concept_footplate",
  ];
  let offset = 1;
  const vertices = (points: Point3[]) => points.forEach(p => rows.push(
    "v " + p.map(value => Math.abs(value) < 5e-7 ? "0" : Number(value.toFixed(6))).join(" "),
  ));
  const face = (a: number, b: number, c: number) =>
    rows.push("f " + (a + offset) + " " + (b + offset) + " " + (c + offset));

  const count = outline.length;
  vertices([...outline.map(([x, y]): Point3 => [x, y, 0]),
    ...outline.map(([x, y]): Point3 => [x, y, -BASE_DEPTH])]);
  for (const [a, b, c] of ShapeUtils.triangulateShape(outline.map(p => new Vector2(...p)), [])) {
    const p = outline[a], q = outline[b], r = outline[c];
    const ccw = (q[0] - p[0]) * (r[1] - p[1]) > (q[1] - p[1]) * (r[0] - p[0]);
    face(a, ccw ? b : c, ccw ? c : b);
    face(a + count, (ccw ? c : b) + count, (ccw ? b : c) + count);
  }
  for (let a = 0; a < count; a++) {
    const b = (a + 1) % count;
    face(a, a + count, b);
    face(b, a + count, b + count);
  }
  offset += count * 2;

  for (const pose of poses) {
    rows.push("o " + pose.cell.region + "_" + pose.cell.id);
    vertices(pose.vertices);
    FACES.forEach(([a, b, c]) => face(a, b, c));
    offset += pose.vertices.length;
  }
  return rows.join("\n") + "\n";
}

export function download(filename: string, content: BlobPart, mime: string) {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
