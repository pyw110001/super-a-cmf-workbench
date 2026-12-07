import { CONNECTED_RANGES, PRESETS, connectedMaxAngle, type ConnectedDesign, type PresetId } from "./connectedDesign.ts";
import { REGIONS, SOLE_RANGES, type Point2, type Point3 } from "./design.ts";
import { readScheme, soleObj, type Scheme } from "./files.ts";
import { sheetAngles, type Sheet } from "./connected.ts";
import { bounds2, planar } from "./trim.ts";
import { readSolidScheme, type SolidScheme } from "./solidFiles.ts";
import { DESIGN_STAGES, WORKBENCH_MODES, creaseDraft, solidDraft, type EditorView, type WorkbenchProject } from "./project.ts";

export interface ConnectedScheme {
  design: ConnectedDesign;
  baseline: ConnectedDesign | null;
  displacement: number;
}

export type WorkbenchScheme =
  { version: 1; data: Scheme } | { version: 2; data: ConnectedScheme } | { version: 3; data: SolidScheme } |
  { version: 4; data: WorkbenchProject };

function object(value: unknown): Record<string,unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) throw new Error("方案缺少所需的参数。");
  return value as Record<string,unknown>;
}

function readNumber(value: unknown, [min,max]: readonly [number,number], label: string) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) {
    throw new Error(label+"应在 "+min+" 至 "+max+" 之间。");
  }
  return value;
}

function readDesign(raw: unknown): ConnectedDesign {
  const src=object(raw);
  const sole=object(src.sole), density=object(src.density);
  if (!PRESETS.some(p=>p.id===src.preset)) throw new Error("方案包含未知的共边模板。");
  const design: ConnectedDesign = {
    preset:src.preset as PresetId,
    sole:{
      length:readNumber(sole.length,SOLE_RANGES.length,"鞋底长度"),
      width:readNumber(sole.width,SOLE_RANGES.width,"鞋底宽度"),
      margin:readNumber(sole.margin,SOLE_RANGES.margin,"边缘留量"),
    },
    unitLength:readNumber(src.unitLength,CONNECTED_RANGES.unitLength,"名义单元长度"),
    unitWidth:readNumber(src.unitWidth,CONNECTED_RANGES.unitWidth,"名义单元宽度"),
    rotation:readNumber(src.rotation,CONNECTED_RANGES.rotation,"整体方向"),
    angle:0,
    density:Object.fromEntries(REGIONS.map(zone=>[zone,readNumber(density[zone],CONNECTED_RANGES.density,"分区节距缩减")])) as ConnectedDesign["density"],
  };
  design.angle=readNumber(src.angle,[0,connectedMaxAngle(design)],"参考折角");
  return design;
}

function readConnectedScheme(src: Record<string,unknown>): ConnectedScheme {
  return {
    design:readDesign(src.design),
    baseline:src.baseline == null ? null : readDesign(src.baseline),
    displacement:readNumber(src.displacement,[0,80],"压板位移"),
  };
}

function readEditor(value: Record<string,unknown>, defaults: EditorView): EditorView {
  const mode = WORKBENCH_MODES.find(([key])=>key===value.mode)?.[0] ?? defaults.mode;
  const view = value.view==="oblique" || value.view==="side" || value.view==="top" ? value.view : defaults.view;
  const region = REGIONS.find(item=>item===value.region) ?? defaults.region;
  return {mode,view,region};
}

function readProject(src: Record<string,unknown>): WorkbenchProject {
  const stage=DESIGN_STAGES.find(item=>item.id===src.activeStage);
  if (!stage) throw new Error("项目缺少有效的设计阶段。");
  const c=object(src.crease), s=object(src.solid);
  const crease=creaseDraft(readConnectedScheme(c));
  const solid=solidDraft(readSolidScheme(s));
  return {activeStage:stage.id,
    crease:{...crease,...readEditor(c,crease), selected:typeof c.selected==="string"?c.selected:null,
      fraction:c.fraction===undefined?crease.fraction:readNumber(c.fraction,[0,1],"折展比例")},
    solid:{...solid,...readEditor(s,solid),
      presentation:s.presentation==="section"||s.presentation==="exploded"?s.presentation:"assembly"},
  };
}

export function readWorkbenchScheme(source: string): WorkbenchScheme {
  let value: unknown;
  try { value=JSON.parse(source.replace(/^\uFEFF/,"")); }
  catch { throw new Error("请选择从工作台保存的 JSON 方案。"); }
  const src=object(value);
  if (src.version === 1) return { version:1,data:readScheme(source) };
  if (src.format!=="water-bomb-sole" || src.units!=="mm" || ![2,3,4].includes(src.version as number)) {
    throw new Error("请选择以毫米记录的 Water Bomb 方案或项目（第 1–4 版）。");
  }
  if (src.version===4) return {version:4,data:readProject(src)};
  if (src.version===3) return {version:3,data:readSolidScheme(src)};
  return {version:2,data:readConnectedScheme(src)};
}

export function writeWorkbenchProject(project: WorkbenchProject) {
  return JSON.stringify({format:"water-bomb-sole",version:4,units:"mm",...project},null,2)+"\n";
}

export function writeConnectedScheme(data: ConnectedScheme) {
  return JSON.stringify({ format:"water-bomb-sole",version:2,units:"mm",...data },null,2)+"\n";
}

export function connectedFold(sheet: Sheet) {
  return JSON.stringify({
    file_spec:1.2,
    file_creator:"Water Bomb Sole Workbench",
    file_classes:["singleModel"],
    frame_classes:["creasePattern"],
    frame_unit:"mm",
    frame_attributes:["2D","orientable","manifold"],
    vertices_coords:sheet.flat.map(planar),
    edges_vertices:sheet.edges.map(e=>e.vertices),
    edges_faces:sheet.edges.map(e=>e.faces),
    edges_assignment:sheet.edges.map(e=>e.assignment),
    edges_foldAngle:sheetAngles(sheet,sheet.initialParameter),
    faces_vertices:sheet.faces.map(f=>f.vertices),
  })+"\n";
}

const round = (value: number) => Number(value.toFixed(7));

export function connectedSvg(sheet: Sheet) {
  const points = sheet.flat.map(planar);
  const { minX,maxX,minY,maxY } = bounds2(points);
  const width = round(maxX-minX), height = round(maxY-minY);
  const coords = ([x,y]: Point2) => [round(x-minX),round(maxY-y)];
  const colors = { B:"#000000",M:"#ff0000",V:"#0000ff" };
  const lines = sheet.edges.flatMap(({ vertices:[a,b], assignment })=>{
    if (assignment==="F") return [];
    const [x,y]=coords(points[a]), [p,q]=coords(points[b]);
    return ['<line x1="'+x+'" y1="'+y+'" x2="'+p+'" y2="'+q+'" stroke="'+colors[assignment]+'"/>'];
  });
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'mm" height="'+height+'mm" viewBox="0 0 '+width+' '+height+'" overflow="visible">',
    '<title>Water Bomb · 整片展开折痕</title>',
    '<desc>Unit: millimetres. Red: mountain. Blue: valley. Black: boundary.</desc>',
    '<g fill="none" stroke-width="0.2">',...lines,'</g>','</svg>','',
  ].join("\n");
}

export function connectedObj(sheet: Sheet, points: Point3[], displacement: number|null) {
  const platform = soleObj(sheet.outline,[],displacement??0).trimEnd();
  const deck = platform.slice(platform.indexOf("o concept_footplate"));
  const offset = sheet.outline.length * 2 + 1;
  return [
    "# Water Bomb connected sole | units: mm | z up",
    displacement===null?"# Current fold-preview posture":"# Platen displacement: "+displacement.toFixed(4)+" mm",
    deck,
    "o water_bomb_connected_core",
    ...points.map(point => "v "+point.map(round).join(" ")),
    ...sheet.faces.map(face => "f "+face.vertices.map(index=>index+offset).join(" ")),
    "",
  ].join("\n");
}
