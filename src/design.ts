export const REGIONS = ["forefoot", "midfoot", "heel"] as const;
export type Region = (typeof REGIONS)[number];
export const REGION_NAME: Record<Region, string> = {
  forefoot: "前掌", midfoot: "中足", heel: "后跟",
};
export const REGION_CODE: Record<Region, string> = {
  forefoot: "F", midfoot: "M", heel: "H",
};

export type Point2 = readonly [x: number, y: number];
export type Point3 = readonly [x: number, y: number, z: number];

export interface SoleSettings {
  length: number;
  width: number;
  margin: number;
}

export interface CellSettings {
  height: number;
  width: number;
  fold: number;
  rotation: number;
  pitchX: number;
  pitchY: number;
  pattern: "aligned" | "staggered";
}

export interface Design {
  sole: SoleSettings;
  regions: Record<Region, CellSettings>;
}

export interface Cell {
  id: string;
  region: Region;
  center: Point2;
  settings: CellSettings;
}

export const SOLE_RANGES = {
  length: [230, 330],
  width: [85, 125],
  margin: [0, 15],
} as const;

export const CELL_RANGES = {
  height: [14, 44],
  width: [14, 40],
  fold: [0, 179.9],
  rotation: [-180, 180],
  pitchX: [10, 65],
  pitchY: [10, 65],
} as const;

export const DEFAULT_CELL: CellSettings = {
  height: 30, width: 24, fold: 55, rotation: 0,
  pitchX: 25, pitchY: 26, pattern: "aligned",
};

export const DEFAULT_DESIGN: Design = {
  sole: { length: 280, width: 105, margin: 4 },
  regions: { forefoot: DEFAULT_CELL, midfoot: DEFAULT_CELL, heel: DEFAULT_CELL },
};

export const RADIANS = Math.PI / 180;
export const clamp = (value: number, low: number, high: number) =>
  Math.min(high, Math.max(low, value));

export function maxFold({ height, width }: Pick<CellSettings, "height" | "width">) {
  // Keep the branch open before either opposing midpoint or mounting edges merge.
  return Math.floor((2 * Math.asin(Math.min(1, width / height)) / RADIANS - 0.1) * 10) / 10;
}

export function cellHeight(height: number, fold: number) {
  return height * Math.cos(fold * RADIANS / 2);
}

export function foldAtHeight(blankHeight: number, height: number) {
  return 2 * Math.acos(clamp(height / blankHeight, 0, 1)) / RADIANS;
}
