import { REGIONS, SOLE_RANGES, type Region } from "./design.ts";
import { LOAD_CASES, MAX_TRAVEL, SOLID_PRESETS, SOLID_RANGES, type BlockSettings, type LoadCase,
  type SolidDesign, type SolidPreset } from "./solidDesign.ts";
import type { SolidPart } from "./solidMesh.ts";

export interface SolidScheme {
  design: SolidDesign;
  baseline: SolidDesign | null;
  displacement: number;
  load: LoadCase;
  selected: string | null;
}

function object(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("块状方案缺少实体参数。");
  return value as Record<string,unknown>;
}

function readNumber(value: unknown, range: readonly [number,number], label: string) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < range[0] || value > range[1]) {
    throw new Error(label + "应在 " + range[0] + " 至 " + range[1] + " 之间。");
  }
  return value;
}

function readDesign(value: unknown): SolidDesign {
  const src = object(value), sole = object(src.sole), stack = object(src.stack), regions = object(src.regions);
  if (!SOLID_PRESETS.some(preset => src.preset === preset.id)) throw new Error("方案包含未知的块状模板。");
  const perSide = readNumber(src.perSide,SOLID_RANGES.perSide,"每侧块数");
  if (!Number.isInteger(perSide)) throw new Error("每侧块数应是整数。");
  const blockYaw = Object.fromEntries(Object.entries(src.blockYaw === undefined ? {} : object(src.blockYaw)).map(([id, yaw]) => {
    if (!/^[LM]-[HMF][0-9]+$/.test(id)) throw new Error("块体方向编号无效。");
    return [id,readNumber(yaw,SOLID_RANGES.yaw,"块体 "+id+" 的方位角")];
  }));
  return {
    preset:src.preset as SolidPreset,
    sole:{
      length: readNumber(sole.length,SOLE_RANGES.length,"鞋底长度"),
      width: readNumber(sole.width,SOLE_RANGES.width,"鞋底宽度"),
      margin: readNumber(sole.margin,SOLE_RANGES.margin,"鞋底留边"),
    },
    stack:{
      forefoot:readNumber(stack.forefoot,SOLID_RANGES.forefoot,"前掌堆叠"),
      heel:readNumber(stack.heel,SOLID_RANGES.heel,"后跟堆叠"),
    },
    perSide,blockYaw,
    regions:Object.fromEntries(REGIONS.map(zone => {
      const block = object(regions[zone]);
      return [zone, {
        opening:readNumber(block.opening,SOLID_RANGES.opening,"名义孔宽"),
        rib:readNumber(block.rib,SOLID_RANGES.rib,"主肋厚度"),
        angle:readNumber(block.angle,SOLID_RANGES.angle,"初始肋角"),
        yaw:block.yaw === undefined ? 0 : readNumber(block.yaw,SOLID_RANGES.yaw,"分区方位角"),
      }];
    })) as Record<Region,BlockSettings>,
  };
}

export function readSolidScheme(value: Record<string,unknown>): SolidScheme {
  if (!LOAD_CASES.some(load => value.load === load.id)) throw new Error("方案包含未知的压缩工况。");
  const selected=value.selected ?? null;
  if (selected !== null && (typeof selected !== "string" || !/^[LM]-[HMF]\d+$/.test(selected))) {
    throw new Error("块体编号无效。");
  }
  return {
    design:readDesign(value.design),
    baseline:value.baseline == null ? null : readDesign(value.baseline),
    displacement:readNumber(value.displacement,[0,MAX_TRAVEL],"下压位移"),
    load:value.load as LoadCase,
    selected,
  };
}

export function writeSolidScheme(data: SolidScheme) {
  return JSON.stringify({ format:"water-bomb-sole",version:3,units:"mm",...data },null,2) + "\n";
}

const mm = (n: number) => String(Number(n.toFixed(6)));

export function solidObj(parts: SolidPart[], travel: number) {
  const lines = ["# Water Bomb solid midsole", "# units: mm", "# displacement: " + mm(travel) + " mm"];
  let offset = 1;
  for (const { id,role,points,faces } of parts) {
    lines.push("o " + id,"g " + role);
    for (const point of points) lines.push("v " + point.map(mm).join(" "));
    for (const face of faces) lines.push("f " + face.map(i => i + offset).join(" "));
    offset += points.length;
  }
  return lines.join("\n") + "\n";
}

export function blockStl(part: SolidPart) {
  const name = "water-bomb-" + part.id + "-mm";
  const lines = ["solid " + name];
  for (const [i,j,k] of part.faces) {
    const a = part.points[i], b = part.points[j], c = part.points[k];
    const [ux,uy,uz] = b.map((v,n) => v - a[n]);
    const [vx,vy,vz] = c.map((v,n) => v - a[n]);
    const cross = [uy*vz - uz*vy,uz*vx - ux*vz,ux*vy - uy*vx];
    const length = Math.hypot(...cross);
    if (length < 1e-10) throw new Error("试样包含退化折面，请复核当前 Block。");
    lines.push("  facet normal " + cross.map(n => mm(n/length)).join(" "),"    outer loop");
    for (const p of [a,b,c]) lines.push("      vertex " + p.map(mm).join(" "));
    lines.push("    endloop","  endfacet");
  }
  lines.push("endsolid " + name);
  return lines.join("\n") + "\n";
}
