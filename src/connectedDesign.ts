import { DEFAULT_DESIGN, RADIANS, REGIONS, clamp, type Region, type SoleSettings } from "./design.ts";

export const PRESETS = [
  { id: "uniform", name: "错列满铺", zone: null, hint: "全底等节距" },
  { id: "forefoot-dense", name: "前掌加密", zone: "forefoot", hint: "前掌节距 −15%" },
  { id: "heel-dense", name: "后跟加密", zone: "heel", hint: "后跟节距 −15%" },
] as const;
export type PresetId = (typeof PRESETS)[number]["id"];

export interface ConnectedDesign {
  preset: PresetId;
  sole: SoleSettings;
  unitLength: number;
  unitWidth: number;
  angle: number;
  rotation: number;
  density: Record<Region, number>;
}

export const CONNECTED_RANGES = {
  unitLength: [22, 56],
  unitWidth: [20, 46],
  rotation: [-45, 45],
  density: [0, 30],
} as const;

export const COMPARISON_TRAVEL = 4;

export function makePreset(preset: PresetId, sole: SoleSettings = DEFAULT_DESIGN.sole): ConnectedDesign {
  const density = { forefoot: 0, midfoot: 0, heel: 0 };
  const rule = PRESETS.find(item => item.id === preset)!;
  if (rule.zone) density[rule.zone] = 15;
  return { preset, sole: { ...sole }, unitLength: 32, unitWidth: 30, angle: 70, rotation: 0, density };
}

export function connectedMaxAngle(design: ConnectedDesign) {
  const a = design.unitLength / 2;
  const b = design.unitWidth / 2;
  const smallest = a * (1 - Math.max(...REGIONS.map(zone => design.density[zone])) / 100);
  // Stay on the open branch with positive projected intervals and row insets.
  const w = Math.min(smallest, b) * .95;
  return Math.floor(2 * Math.asin(w / a) / RADIANS * 10) / 10;
}

export function foldParameter(design: ConnectedDesign) {
  return design.unitLength / 2 * Math.sin(clamp(design.angle, 0, connectedMaxAngle(design)) * RADIANS / 2);
}

export function branchHeight(b: number, w: number) {
  return w + 2 * b * b * w / (b * b + w * w);
}

export function parameterAtTravel(b: number, w0: number, displacement: number) {
  if (displacement <= 0) return w0;
  const target = branchHeight(b, w0) - displacement;
  if (target <= 0) return 0;
  let lo = 0, hi = w0;
  for (let i = 0; i < 48; i++) {
    const mid = (lo + hi) / 2;
    if (branchHeight(b, mid) < target) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}
