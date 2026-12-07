import { DEFAULT_DESIGN, REGIONS, type Region, type SoleSettings } from "./design.ts";

export const SOLID_PRESETS = [
  { id: "staggered", label: "基准错列", change: "全区 3.2 mm 肋" },
  { id: "thin-forefoot", label: "前掌薄肋", change: "前掌 2.8 mm 肋" },
  { id: "thick-heel", label: "后跟厚肋", change: "后跟 4.0 mm 肋" },
  { id: "angled-forefoot", label: "前掌斜列", change: "前掌 18 mm 孔 · +12°" },
  { id: "wide-open", label: "疏排大孔", change: "每侧 6 块 · 23 mm 孔" },
] as const;

export type SolidPreset = (typeof SOLID_PRESETS)[number]["id"];

export interface BlockSettings {
  opening: number;
  rib: number;
  angle: number;
  yaw?: number;
}

export interface SolidDesign {
  preset: SolidPreset;
  sole: SoleSettings;
  stack: { forefoot: number; heel: number };
  perSide: number;
  regions: Record<Region, BlockSettings>;
  blockYaw?: Record<string, number>;
}

export const SOLID_RANGES = {
  forefoot: [20, 33], heel: [24, 40], perSide: [5, 9],
  opening: [10, 29], rib: [2.5, 5], angle: [12, 34], yaw: [-20, 20],
} as const;

export const LOAD_CASES = [
  { id: "uniform", label: "整底均匀下压" },
  { id: "heel", label: "后跟外侧 · Ø50 mm" },
  { id: "forefoot", label: "前掌 · Ø50 mm" },
  { id: "sample", label: "单块平压" },
] as const;

export type LoadCase = (typeof LOAD_CASES)[number]["id"];
export type BlockSide = "lateral" | "medial";
export const SIDE_NAME: Record<BlockSide, string> = { lateral: "外侧", medial: "内侧" };

export const SOLID_ZONES = [.32, .57] as const;
export const OUTSOLE = 3;
export const CARRIER = 3;
export const PAD = 1.5;
export const TEST_TRAVEL = 4;
export const MAX_TRAVEL = 8;
export const LOAD_RADIUS = 25;

export function solidPreset(preset: SolidPreset, sole: SoleSettings = DEFAULT_DESIGN.sole): SolidDesign {
  const regions = Object.fromEntries(REGIONS.map(zone => [zone, {
    opening: preset === "wide-open" ? 23 : preset === "angled-forefoot" && zone === "forefoot" ? 18 : 20,
    yaw: preset === "angled-forefoot" && zone === "forefoot" ? 12 : 0,
    angle: 22,
    rib: preset === "thin-forefoot" && zone === "forefoot" ? 2.8
      : preset === "thick-heel" && zone === "heel" ? 4 : 3.2,
  }])) as SolidDesign["regions"];
  return { preset, sole: { ...sole }, stack: { forefoot: 24, heel: 32 }, perSide: preset === "wide-open" ? 6 : 7,
    regions, blockYaw: {} };
}

export function solidRegion(x: number, length: number): Region {
  return x < length * SOLID_ZONES[0] ? "heel" : x < length * SOLID_ZONES[1] ? "midfoot" : "forefoot";
}
