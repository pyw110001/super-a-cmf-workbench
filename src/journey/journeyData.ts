import type { CmfFaceRange } from "../cmf/cmfFocus.ts";
import type { CmfAsset, CmfManifest, CmfProject, JourneyStep, ShoeFold } from "../cmf/cmfProject.ts";
import ghTraces from "./gh-traces.json" with { type: "json" };

export interface WindowMeasurement {
  xMm: number;
  yMm: number;
  lowerMm: number;
  upperMm: number;
  clearanceMm: number;
}

export interface GhTrace {
  fold: ShoeFold;
  revision: string;
  sha256: string;
  sourceSha256: string;
  soleRevision: string;
  soleSha256: string;
  rim: number[][];
  section: { part: string; paths: number[][][] }[];
  measurement: WindowMeasurement | null;
  feature: { id: string; sketch: string[]; parts: string[]; editorRegion: string; footprintX: number[] };
  ranges: CmfFaceRange[];
}

export const GH_TRACES = ghTraces as readonly GhTrace[];
export const WATERBOMB_TRACES = GH_TRACES.filter(trace => trace.fold === "waterbomb");

export const FEATURE_LABELS = {
  waterbomb: { name: "后跟收拢与腰窗", summary: "两处收拢中心夹住一段腰窗。", english: "Waterbomb" },
  miura: { name: "前掌斜折带", summary: "沿前掌弯折方向连接三段斜折带。", english: "Miura-ori" },
  yoshimura: { name: "菱形折面与 A 字桥", summary: "桥脚两侧的菱形折面收向中足。", english: "Yoshimura" },
} satisfies Record<ShoeFold, { name: string; summary: string; english: string }>;

export function findTrace(manifest: CmfManifest) {
  return GH_TRACES.find(trace => trace.sha256 === manifest.sha256 && trace.revision === manifest.revision &&
    trace.soleRevision === manifest.assembly?.soleRevision && trace.soleSha256 === manifest.assembly.soleSha256 &&
    trace.sourceSha256 === manifest.source.sha256);
}

export function journeyDraftKey(asset: CmfAsset) {
  return findTrace(asset.manifest)?.fold === "waterbomb" ? "waterbomb-opening" : asset.manifest.sha256;
}

export function locateJourney(project: CmfProject, step: JourneyStep, editing = false): CmfProject {
  const trace = findTrace(project.asset.manifest);
  if (!trace) return project;
  const variant = project.journey?.variant;
  return { ...project, journey: { fold: trace.fold, feature: trace.feature.id, step, editing, ...(variant && { variant }) } };
}
