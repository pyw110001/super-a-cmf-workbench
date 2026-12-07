import { makePreset } from "./connectedDesign.ts";
import type { ConnectedScheme } from "./connectedFiles.ts";
import type { Region } from "./design.ts";
import { solidPreset } from "./solidDesign.ts";
import type { SolidScheme } from "./solidFiles.ts";
import type { CameraView, SolidPresentation } from "./viewer.ts";

export const DESIGN_STAGES = [
  { id: "crease", label: "折纸草图" },
  { id: "solid", label: "实体调校" },
] as const;
export type DesignStage = (typeof DESIGN_STAGES)[number]["id"];

export const WORKBENCH_MODES = [
  ["layout","排鞋底"],["unit","看单元"],["press","做压缩"],["compare","比方案"],
] as const;
export type Mode = (typeof WORKBENCH_MODES)[number][0];

export interface EditorView {
  mode: Mode;
  view: CameraView;
  region: Region;
}

export interface CreaseDraft extends ConnectedScheme, EditorView {
  selected: string | null;
  fraction: number;
}

export interface SolidDraft extends SolidScheme, EditorView {
  presentation: SolidPresentation;
}

export interface WorkbenchProject {
  activeStage: DesignStage;
  crease: CreaseDraft;
  solid: SolidDraft;
}

export function creaseDraft(scheme: ConnectedScheme = {design:makePreset("uniform"),baseline:null,displacement:0}): CreaseDraft {
  return {...scheme,mode:scheme.displacement>0?"press":"layout",view:scheme.displacement>0?"side":"oblique",
    region:"forefoot",selected:null,fraction:1};
}

export function solidDraft(scheme: SolidScheme = {design:solidPreset("staggered"),baseline:null,displacement:0,
  load:"uniform",selected:null}): SolidDraft {
  return {...scheme,mode:scheme.displacement>0||scheme.load!=="uniform"?"press":"layout",
    view:scheme.displacement>0?"side":"oblique",region:"forefoot",presentation:"assembly"};
}

export function newProject(): WorkbenchProject {
  return {activeStage:"solid",crease:creaseDraft(),solid:solidDraft()};
}
