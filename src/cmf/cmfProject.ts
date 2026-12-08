export const CMF_FORMAT = "water-bomb-cmf";
export const CMF_ASSET_FORMAT = "water-bomb-cmf-asset";
export const MAX_CMF_GLB_BYTES = 16 * 1024 * 1024;
export const MAX_PROJECT_BYTES = Math.ceil(MAX_CMF_GLB_BYTES / 3) * 4 + 512 * 1024;

export const VARIANT_IDS = ["A", "B"] as const;
export type VariantId = typeof VARIANT_IDS[number];

export const MATERIALS = {
  foam: { label: "微孔泡棉", repeatMm: 6, bump: 0.00037 },
  weave: { label: "斜纹织物", repeatMm: 5, bump: 0.00031 },
  rubber: { label: "细纹橡胶", repeatMm: 3.5, bump: 0.00024 },
  film: { label: "平滑覆膜", repeatMm: 5, bump: 0 },
  openKnit: { label: "疏织网眼", repeatMm: 4.5, bump: 0.00046 },
  fineKnit: { label: "细密平针", repeatMm: 3.5, bump: 0.00033 },
  denseKnit: { label: "加密横纹", repeatMm: 3, bump: 0.00033 },
} as const;
export const KNIT_PRESETS = ["openKnit", "fineKnit", "denseKnit", "weave"] as const;

export const FINISHES = {
  matte: { label: "哑光", roughness: 0.83, clearcoat: 0 },
  satin: { label: "半哑", roughness: 0.53, clearcoat: 0.12 },
  gloss: { label: "亮面", roughness: 0.25, clearcoat: 0.56 },
} as const;

export const CMF_VIEWS = [
  { id: "oblique", label: "外侧斜视" },
  { id: "lateral", label: "外侧" },
  { id: "medial", label: "内侧" },
  { id: "top", label: "俯视" },
  { id: "bottom", label: "底视" },
  { id: "detail", label: "后跟近看" },
  { id: "upperDetail", label: "鞋面工艺近看" },
] as const;

export type MaterialPreset = keyof typeof MATERIALS;
export type FinishPreset = keyof typeof FINISHES;
export type CmfView = typeof CMF_VIEWS[number]["id"];
export type CmfLayer = "base" | "film" | "print";

export interface CmfRegion {
  id: string;
  label: string;
  nodes: string[];
  kind?: "sole" | "knit" | "trim";
  filmNodes?: string[];
  printNodes?: string[];
  faceCount?: number;
}

export interface CmfAssembly {
  soleRevision: string;
  soleSha256: string;
  upperRevision: string;
  referenceFile: string;
  referencePages: string;
}

export interface CmfManifest {
  format: typeof CMF_ASSET_FORMAT;
  version: 1 | 2;
  id: string;
  revision: string;
  file: string;
  sha256: string;
  source: {
    file: string;
    sha256: string;
    variant: string;
    displacementMm: number;
  };
  assembly?: CmfAssembly;
  orientation: { unit: "m"; up: "+Y"; toe: "+X"; lateral: "+Z" };
  dimensionsMm: { length: number; width: number; height: number };
  regions: CmfRegion[];
}

export interface CmfAsset {
  manifest: CmfManifest;
  glbBase64: string;
}

export interface CmfKnit {
  directionDeg: number;
  relief: number;
}

export interface CmfFilm {
  enabled: boolean;
  tint: string;
  strength: number;
  gloss: number;
}

export interface CmfPrint {
  enabled: boolean;
  color: string;
  gloss: number;
  relief: number;
}

export interface CmfAssignment {
  color: string;
  material: MaterialPreset;
  finish: FinishPreset;
  repeatMm: number;
  knit?: CmfKnit;
  film?: CmfFilm;
  print?: CmfPrint;
  materialCode: string;
  process: string;
  sampleId: string;
}

export interface CmfVariant {
  name: string;
  assignments: Record<string, CmfAssignment>;
}

export type JourneyStep = "sketch" | "solid" | "cmf";

export interface JourneyBookmark {
  fold: ShoeFold;
  feature: string;
  step: JourneyStep;
  editing: boolean;
  variant?: VariantId;
  editorRegion?: string;
}

export interface CmfProject {
  format: typeof CMF_FORMAT;
  version: 1 | 2;
  asset: CmfAsset;
  variants: Record<VariantId, CmfVariant>;
  view: CmfView;
  journey?: JourneyBookmark;
}

const SHA256 = /^[a-f0-9]{64}$/;
const ID = /^[a-z0-9][a-z0-9._-]{0,95}$/;
const HEX = /^#[0-9a-f]{6}$/i;

export function isUpperRegion(region: CmfRegion) {
  return region.kind === "knit" || region.kind === "trim";
}

export function isKnitMaterial(value: MaterialPreset) {
  return KNIT_PRESETS.some(id => id === value);
}

function object(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("文件缺少需要的分区或方案记录。");
  }
  return value as Record<string, unknown>;
}

function text(value: unknown, label: string, maxLength: number, required = false): string {
  if (typeof value !== "string" || value.length > maxLength || (required && !value.trim())) {
    throw new Error(label + "缺失或长度无效。");
  }
  return value;
}

function number(value: unknown, label: string, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) {
    throw new Error(label + "超出可用范围。");
  }
  return value;
}

function enabled(value: unknown, label: string): boolean {
  if (typeof value !== "boolean") throw new Error(label + "开关记录无效。");
  return value;
}

function checkedText(value: unknown, label: string, pattern: RegExp): string {
  const result = text(value, label, 128, true);
  if (!pattern.test(result)) throw new Error(label + "格式无效。");
  return result;
}

function readAssembly(value: unknown): CmfAssembly {
  const raw = object(value);
  return {
    soleRevision: checkedText(raw.soleRevision, "鞋底版号", ID),
    soleSha256: checkedText(raw.soleSha256, "鞋底 GLB SHA-256", SHA256),
    upperRevision: checkedText(raw.upperRevision, "鞋面版号", ID),
    referenceFile: text(raw.referenceFile, "鞋面参考", 200, true),
    referencePages: text(raw.referencePages, "参考页码", 60, true),
  };
}

export function readCmfManifest(value: unknown): CmfManifest {
  const raw = object(value);
  const version = raw.version;
  if (raw.format !== CMF_ASSET_FORMAT || (version !== 1 && version !== 2)) {
    throw new Error("请选择 CMF 分区表 JSON。");
  }
  const source = object(raw.source);
  const orientation = object(raw.orientation);
  if (orientation.unit !== "m" || orientation.up !== "+Y" || orientation.toe !== "+X" ||
      orientation.lateral !== "+Z") {
    throw new Error("GLB 应以米为单位，+Y 向上、+X 指向鞋头、+Z 指向外侧。");
  }
  const dimensions = object(raw.dimensionsMm);
  if (!Array.isArray(raw.regions) || raw.regions.length === 0) throw new Error("分区表没有可编辑部位。");
  const regionIds = new Set<string>();
  const nodeNames = new Set<string>();

  function readNodes(list: unknown, label: string) {
    if (!Array.isArray(list) || list.length === 0) throw new Error(label + "缺少网格节点。");
    return list.map(value => {
      const name = text(value, "网格节点名", 128, true);
      if (nodeNames.has(name)) throw new Error("网格节点重复分配 " + name);
      nodeNames.add(name);
      return name;
    });
  }

  const regions = raw.regions.map((item): CmfRegion => {
    const row = object(item);
    const id = checkedText(row.id, "部位编号", ID);
    if (regionIds.has(id)) throw new Error("部位 " + id + " 重复。");
    regionIds.add(id);
    const region: CmfRegion = {
      id, nodes: readNodes(row.nodes, id), label: text(row.label, "部位名称", 80, true),
      faceCount: row.faceCount as number | undefined,
    };
    if (row.faceCount !== undefined && (!Number.isSafeInteger(row.faceCount) || Number(row.faceCount) <= 0)) {
      throw new Error("部位 " + id + " 的三角面统计无效。");
    }
    if (version === 2) {
      if (row.kind !== "sole" && row.kind !== "knit" && row.kind !== "trim") {
        throw new Error("部位 " + id + " 的结构归属无效。");
      }
      region.kind = row.kind;
      if (row.filmNodes !== undefined) region.filmNodes = readNodes(row.filmNodes, id + " 覆膜 ");
      if (row.printNodes !== undefined) region.printNodes = readNodes(row.printNodes, id + " 胶印 ");
      if (row.kind === "sole" && (region.filmNodes || region.printNodes)) {
        throw new Error("鞋面工艺节点必须绑定鞋面部位。");
      }
    }
    return region;
  });
  if (version === 2 && (!regions.some(isUpperRegion) || !regions.some(region => region.kind === "sole"))) {
    throw new Error("整鞋的分区表应包含鞋面与鞋底。");
  }
  return {
    format: CMF_ASSET_FORMAT,
    version,
    id: checkedText(raw.id, "资产编号", ID),
    revision: checkedText(raw.revision, "几何版号", ID),
    file: text(raw.file, "GLB 文件名", 180, true),
    sha256: checkedText(raw.sha256, "GLB SHA-256", SHA256),
    source: {
      file: text(source.file, "源文件名", 200, true),
      sha256: checkedText(source.sha256, "原始几何 SHA-256", SHA256),
      variant: text(source.variant, "源方案", 100, true),
      displacementMm: number(source.displacementMm, "下压位移", 0, 100),
    },
    ...(version === 2 ? { assembly: readAssembly(raw.assembly) } : {}),
    orientation: { unit: "m", up: "+Y", toe: "+X", lateral: "+Z" },
    dimensionsMm: {
      length: number(dimensions.length, "模型长度", 0.1, 1500),
      width: number(dimensions.width, "模型宽度", 0.1, 1500),
      height: number(dimensions.height, "模型高度", 0.1, 1500),
    },
    regions,
  };
}

const UPPER_COLORS: Record<string, [string, string]> = {
  "upper.vamp": ["#8fcdd1", "#b4afa3"],
  "upper.lateral": ["#83bfc6", "#b0aa9d"],
  "upper.medial": ["#88c4c8", "#b4aea1"],
  "upper.heel": ["#669da7", "#a39c8f"],
  "upper.tongue": ["#abd6d6", "#c2bbae"],
  "upper.collar": ["#202b2e", "#58534b"],
  "upper.laces": ["#1c2628", "#615a50"],
};

const SUPER_A_COLORS: Record<string, [string, string]> = {
  "upper.vamp": ["#a6d5d9", "#b4afa3"],
  "upper.lateral": ["#a0cfd6", "#b0aa9d"],
  "upper.medial": ["#a0cfd6", "#b4aea1"],
  "upper.heel": ["#9dcad0", "#a9a294"],
  "upper.tongue": ["#b0d7d9", "#c2bbae"],
  "upper.collar": ["#24282a", "#58534b"],
  "upper.laces": ["#212527", "#615a50"],
  "midsole.shell": ["#eee8da", "#bcb6aa"],
  "midsole.heel": ["#81adc7", "#a5a299"],
  "midsole.folds": ["#81adc7", "#a5a299"],
  "midsole.window": ["#aeaea2", "#989388"],
  "midsole.bridge": ["#f3ede0", "#c2bcb0"],
  "midsole.forefoot": ["#e8e2d2", "#b9b3a8"],
  "outsole.rubber": ["#26292b", "#454340"],
};

export const FOLD_NAMES = { waterbomb: "水雷折", miura: "三浦折", yoshimura: "吉村折" } as const;
export type ShoeFold = keyof typeof FOLD_NAMES;

export function shoeFold(manifest: CmfManifest): ShoeFold | undefined {
  const revision = manifest.assembly?.soleRevision ?? manifest.revision;
  switch (revision) {
    case "gh-super-a-wb-01":
    case "gh-super-a-wb-02":
    case "gh-super-a-wb-02-h112": return "waterbomb";
    case "gh-super-a-miura-01": return "miura";
    case "gh-super-a-yoshimura-01": return "yoshimura";
  }
}

function newAssignment(region: CmfRegion, variant: VariantId, whole: boolean, fold?: ShoeFold): CmfAssignment {
  const id = region.id;
  const material: MaterialPreset = region.kind === "knit"
    ? id === "upper.vamp" ? "openKnit" : id === "upper.heel" ? "denseKnit" : "fineKnit"
    : id === "outsole.rubber" ? "rubber" : region.kind === "trim" ? "weave" : "foam";
  const opening = id === "midsole.window";
  const contrast = variant === "A";
  const accent = id === "midsole.folds" && contrast
    ? fold === "miura" ? "#89bcb0" : fold === "yoshimura" ? "#e5a480" : undefined
    : undefined;
  const foldColor = accent ?? (fold ? SUPER_A_COLORS[id]?.[contrast ? 0 : 1] : undefined);
  const color = foldColor ?? (isUpperRegion(region) ? (UPPER_COLORS[id]?.[contrast ? 0 : 1] ?? "#a8b5b2")
    : material === "rubber" ? (contrast ? "#323c3d" : "#454340")
    : opening ? (contrast ? (whole ? "#8aaeb2" : "#37686b") : "#a49f95")
      : (contrast ? "#ebe5d6" : "#b9b3a8"));
  return {
    material, color, finish: contrast && opening ? "satin" : "matte",
    repeatMm: MATERIALS[material].repeatMm, materialCode: "", process: "", sampleId: "",
    ...(region.kind === "knit" ? { knit: { directionDeg: 0, relief: contrast ? 0.62 : 0.50 } } : {}),
    ...(region.filmNodes ? { film: { enabled: true, tint: contrast ? "#bce4e4" : "#b6b0a3",
      strength: contrast ? 0.27 : 0.18, gloss: contrast ? 0.67 : 0.42 } } : {}),
    ...(region.printNodes ? { print: { enabled: true, color: contrast ? (fold ? "#172428" : "#152c30") : (fold ? "#777066" : "#827c70"),
      gloss: contrast ? 0.43 : 0.28, relief: contrast ? 0.44 : 0.30 } } : {}),
  };
}

export function newCmfProject(asset: CmfAsset): CmfProject {
  const whole = asset.manifest.version === 2;
  const fold = shoeFold(asset.manifest);
  const variant = (id: VariantId, name: string): CmfVariant => ({
    name,
    assignments: Object.fromEntries(asset.manifest.regions.map(region => [region.id, newAssignment(region, id, whole, fold)])),
  });
  return { format: CMF_FORMAT, version: asset.manifest.version, asset, view: fold ? "lateral" : "oblique",
    variants: { A: variant("A", whole ? "海蓝竞训" : "折面显影"), B: variant("B", "低对比通勤") } };
}

export function canAttachSuperA(project: CmfProject, assembly: CmfAsset) {
  const sole = project.asset.manifest;
  if (sole.version !== 1 || sole.sha256 !== assembly.manifest.assembly?.soleSha256) return false;
  const target = assembly.manifest.regions.filter(region => region.kind === "sole");
  return target.length === sole.regions.length && target.every(region => {
    const current = sole.regions.find(item => item.id === region.id);
    return current && current.nodes.length === region.nodes.length &&
      current.nodes.every(node => region.nodes.includes(node));
  });
}

export function attachSuperA(project: CmfProject, asset: CmfAsset): CmfProject {
  if (!canAttachSuperA(project, asset)) throw new Error("此鞋底版本与 SUPER A 鞋面的装配边界不一致。");
  const next = newCmfProject(asset);
  for (const id of VARIANT_IDS) {
    const previous = project.variants[id];
    next.variants[id].name = previous.name;
    for (const region of project.asset.manifest.regions) {
      next.variants[id].assignments[region.id] = { ...previous.assignments[region.id] };
    }
  }
  return { ...next, view: project.view };
}

export function isCmfProject(value: unknown): boolean {
  return typeof value === "object" && value !== null && (value as { format?: unknown }).format === CMF_FORMAT;
}

function readAssignment(value: unknown, region: CmfRegion): CmfAssignment {
  const row = object(value);
  const { label } = region;
  if (typeof row.material !== "string" || !Object.hasOwn(MATERIALS, row.material) ||
      typeof row.finish !== "string" || !Object.hasOwn(FINISHES, row.finish)) {
    throw new Error(label + "包含未知材质或表面效果。");
  }
  const material = row.material as MaterialPreset;
  const assignment: CmfAssignment = {
    color: checkedText(row.color, label + "颜色", HEX),
    material, finish: row.finish as FinishPreset,
    repeatMm: number(row.repeatMm, "纹理周期", 1, 20),
    materialCode: text(row.materialCode, "材料编号", 80),
    process: text(row.process, "表面工艺", 120),
    sampleId: text(row.sampleId, "实物样号", 80),
  };
  if (region.kind === "knit") {
    if (!isKnitMaterial(material)) throw new Error(label + "的织纹类型无效。");
    const knit = object(row.knit);
    assignment.knit = {
      directionDeg: number(knit.directionDeg, "织纹方向", -180, 180),
      relief: number(knit.relief, "织纹凹凸", 0, 1),
    };
  }
  if (region.filmNodes) {
    const film = object(row.film);
    assignment.film = {
      enabled: enabled(film.enabled, "覆膜"), tint: checkedText(film.tint, "覆膜罩色", HEX),
      strength: number(film.strength, "覆膜罩色强度", 0, 1), gloss: number(film.gloss, "覆膜光泽", 0, 1),
    };
  }
  if (region.printNodes) {
    const print = object(row.print);
    assignment.print = {
      enabled: enabled(print.enabled, "胶印"), color: checkedText(print.color, "胶印颜色", HEX),
      gloss: number(print.gloss, "胶印光泽", 0, 1), relief: number(print.relief, "胶印凸感", 0, 1),
    };
  }
  return assignment;
}

export function readCmfProject(value: unknown): CmfProject {
  const raw = object(value);
  if (raw.format !== CMF_FORMAT || (raw.version !== 1 && raw.version !== 2)) {
    throw new Error("这个 CMF 存档版本无法打开。");
  }
  const asset = object(raw.asset);
  const manifest = readCmfManifest(asset.manifest);
  if (manifest.version !== raw.version) throw new Error("存档版本与 CMF 资产类型不匹配。");
  const glbBase64 = text(asset.glbBase64, "存档中的 GLB", Math.ceil(MAX_CMF_GLB_BYTES / 3) * 4, true);
  const variants = object(raw.variants);
  function readVariant(id: VariantId): CmfVariant {
    const variant = object(variants[id]);
    const assignments = object(variant.assignments);
    if (Object.keys(assignments).length !== manifest.regions.length) {
      throw new Error("方案 " + id + " 的材质记录与几何分区不匹配。");
    }
    return {
      name: text(variant.name, "方案名称", 40),
      assignments: Object.fromEntries(manifest.regions.map(region => [
        region.id, readAssignment(Object.hasOwn(assignments, region.id) ? assignments[region.id] : null, region),
      ])),
    };
  }
  const view = CMF_VIEWS.find(view => view.id === raw.view)?.id;
  if (!view || (view === "upperDetail" && manifest.version === 1)) throw new Error("存档中的评审视角无效。");
  let journey: JourneyBookmark | undefined;
  if (raw.journey !== undefined) {
    const { fold: storedFold, feature, step, editing, variant, editorRegion } = object(raw.journey);
    const fold = shoeFold(manifest);
    if (manifest.version !== 2 || !fold || storedFold !== fold ||
        (step !== "sketch" && step !== "solid" && step !== "cmf") ||
        typeof editing !== "boolean" || (editing && step !== "cmf") ||
        (variant !== undefined && variant !== "A" && variant !== "B") ||
        (editorRegion !== undefined && (!editing || typeof editorRegion !== "string" ||
          !manifest.regions.some(region => region.id === editorRegion)))) {
      throw new Error("存档中的设计演进位置无效。");
    }
    journey = {
      fold, feature: checkedText(feature, "追踪部位", ID), step, editing,
      ...(variant && { variant }), ...(editorRegion && { editorRegion }),
    };
  }
  return {
    format: CMF_FORMAT, version: manifest.version, asset: { manifest, glbBase64 },
    variants: { A: readVariant("A"), B: readVariant("B") }, view,
    ...(journey && { journey }),
  };
}

export function writeCmfProject(project: CmfProject): string {
  return JSON.stringify(project, null, 2) + "\n";
}

export function variantTitle(project: CmfProject, variant: VariantId): string {
  return project.variants[variant].name.trim() || "方案 " + variant;
}

export function cmfMaterialsCsv(project: CmfProject): string {
  const { manifest } = project.asset;
  const assembly = manifest.assembly;
  const headers = [
    "方案", "方案名称", "几何版号", "GLB SHA-256", "结构源文件", "结构源方案", "下压位移_mm", "部位编号", "部位",
    "颜色_sRGB", "预览材质", "纹理周期_mm", "表面效果", "渲染粗糙度", "材料编号", "表面工艺", "实物样号",
  ];
  if (assembly) headers.push("鞋底版号", "鞋面版号", "鞋身分区", "织纹方向_deg", "织纹凹凸",
    "覆膜", "覆膜罩色_sRGB", "罩色强度", "覆膜光泽", "胶印", "胶印颜色_sRGB", "胶印光泽", "胶印凸感");
  const rows = VARIANT_IDS.flatMap(id => manifest.regions.map(region => {
    const assignment = project.variants[id].assignments[region.id];
    const finish = FINISHES[assignment.finish];
    const row = [id, variantTitle(project, id), manifest.revision, manifest.sha256, manifest.source.file,
      manifest.source.variant, manifest.source.displacementMm, region.id, region.label, assignment.color,
      MATERIALS[assignment.material].label, assignment.repeatMm, finish.label, finish.roughness,
      assignment.materialCode, assignment.process, assignment.sampleId];
    const { knit, film, print } = assignment;
    if (assembly) row.push(assembly.soleRevision, assembly.upperRevision, isUpperRegion(region) ? "鞋面" : "鞋底",
      knit?.directionDeg ?? "", knit?.relief ?? "",
      film ? (film.enabled ? "启用" : "关闭") : "", film?.tint ?? "", film?.strength ?? "", film?.gloss ?? "",
      print ? (print.enabled ? "启用" : "关闭") : "", print?.color ?? "", print?.gloss ?? "", print?.relief ?? "");
    return row;
  }));
  return "\ufeff" + [headers, ...rows].map(row => row.map(value => {
    const cell = typeof value === "string" && /^\s*[=+\-@]/.test(value) ? "'" + value : String(value);
    return '"' + cell.replaceAll('"', '""') + '"';
  }).join(",")).join("\r\n") + "\r\n";
}

