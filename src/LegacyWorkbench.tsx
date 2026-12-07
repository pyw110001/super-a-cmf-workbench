import { useMemo, useState } from "react";
import {
  REGION_NAME, cellHeight, clamp, maxFold,
  type Cell, type CellSettings, type Design, type Region, type SoleSettings,
} from "./design.ts";
import { CompareControls, LayoutControls, LimitMessage, PressControls, UnitControls, millimetres } from "./Controls.tsx";
import { creaseSvg, download, soleObj, writeScheme, type Scheme } from "./files.ts";
import { buildLayout } from "./layout.ts";
import { initialHeight, poseCells, type CellPose } from "./simulation.ts";
import { useMotion } from "./useMotion.ts";
import { Viewport } from "./Viewport.tsx";
import { moduleVertices } from "./waterbomb.ts";
import type { CameraView, SceneFrame } from "./viewer.ts";

import { WorkbenchShell, type Mode, type WorkbenchBindings } from "./WorkbenchShell.tsx";

export function LegacyWorkbench({ initial, bindings, onUpgrade, onSolid }: {
  initial: Scheme;
  bindings: WorkbenchBindings;
  onUpgrade: (sole: SoleSettings) => void;
  onSolid: (sole: SoleSettings) => void;
}) {
  const { setNotice } = bindings;
  const [design, setDesign] = useState<Design>(initial.design);
  const [baseline, setBaseline] = useState<Design | null>(initial.baseline);
  const [region, setRegion] = useState<Region>("forefoot");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>(initial.displacement > 0 ? "press" : "layout");
  const [view, setView] = useState<CameraView>(initial.displacement > 0 ? "side" : "oblique");
  const [requestedTravel, setRequestedTravel] = useState(initial.displacement);
  const [previewFold, setPreviewFold] = useState<number | null>(null);

  const layout = useMemo(() => buildLayout(design), [design]);
  const baselineLayout = useMemo(() => baseline ? buildLayout(baseline) : null, [baseline]);
  const report = useMotion(layout);
  const baselineReport = useMotion(baselineLayout);
  const home = report?.initialHeight ?? initialHeight(layout.cells);

  const settings = design.regions[region];
  const selected = layout.cells.find(cell => cell.id === selectedId)
    ?? layout.cells.filter(cell => cell.region === region).at(-1);
  const hasPress = mode === "press" || (mode === "compare" && baseline !== null);
  const available = mode === "compare"
    ? Math.min(report?.maxStroke ?? 0, baselineReport?.maxStroke ?? 0)
    : report?.maxStroke ?? 0;
  const travel = hasPress ? clamp(requestedTravel, 0, available) : 0;
  const unitAngle = clamp(previewFold ?? settings.fold, 0, settings.fold);
  const poses = useMemo(() => poseCells(layout.cells, travel, home), [layout.cells, travel, home]);
  const atLimit = Boolean(hasPress && report && travel >= report.maxStroke - .016);
  const showLimit = report?.limit.kind === "initial" || atLimit;
  const highlighted = showLimit ? report?.limit.cellIds ?? [] : [];
  const unitCell: Cell = { id: selected?.id ?? "sample", region, center: [0, 0], settings };
  const unitPose: CellPose = {
    cell: unitCell, height: cellHeight(settings.height, unitAngle),
    fold: unitAngle, vertices: moduleVertices(settings.height, settings.width, unitAngle), engaged: false,
  };
  const frame: SceneFrame = {
    outline: layout.outline, poses: mode === "unit" ? [unitPose] : poses,
    inspect: mode === "unit", platen: hasPress && layout.cells.length ? home - travel : null,
    selected: selected?.id ?? null, highlighted: mode === "unit" ? [] : highlighted,
    highlightKind: report?.limit.kind === "fold" ? "fold" : "contact",
  };

  function changeMode(next: Mode) {
    if (mode === next) return;
    setMode(next);
    setView(next === "press" ? "side" : "oblique");
    if (next === "unit") setPreviewFold(null);
  }

  function changeRegion(next: Region) {
    setRegion(next);
    setSelectedId(null);
    setPreviewFold(null);
  }

  function changeSettings(patch: Partial<CellSettings>) {
    const next = { ...settings, ...patch };
    const limited = Math.min(next.fold, maxFold(next));
    if (limited !== next.fold) setNotice({ text: "已按新尺寸将山折角调整到几何上限 " + limited + "°。" });
    next.fold = limited;
    if ((Object.keys(next) as (keyof CellSettings)[]).every(key => next[key] === settings[key])) return;
    setDesign(current => ({ ...current, regions: { ...current.regions, [region]: next } }));
    setRequestedTravel(0);
    if (patch.fold !== undefined) setPreviewFold(null);
  }

  function changeSole(patch: Partial<SoleSettings>) {
    if ((Object.keys(patch) as (keyof SoleSettings)[]).every(key => design.sole[key] === patch[key])) return;
    setDesign(current => ({ ...current, sole: { ...current.sole, ...patch } }));
    setRequestedTravel(0);
  }

  function pickModule(id: string, open: boolean) {
    const cell = layout.cells.find(item => item.id === id);
    if (!cell) return;
    setRegion(cell.region);
    setSelectedId(cell.id);
    if (open) changeMode("unit");
  }

  function locateContact() {
    if (!report) return;
    setRequestedTravel(report.maxStroke);
    setView("oblique");
    const first = report.limit.cellIds[0];
    if (first) pickModule(first, false);
  }

  function saveScheme() {
    download("water-bomb-sole.json", writeScheme({ design, baseline, displacement: travel }), "application/json");
    setNotice({ text: "已保存方案 JSON。" });
  }

  function exportFile(format: "svg" | "obj") {
    if (format === "svg") {
      download("water-bomb-" + (selected?.id ?? region) + ".svg", creaseSvg(settings), "image/svg+xml");
      setNotice({ text: "已导出单元折痕 SVG。" });
    } else {
      download("water-bomb-sole.obj", soleObj(layout.outline, poses, travel), "text/plain");
      setNotice({ text: "已导出鞋底 OBJ，坐标单位为 mm。" });
    }
  }

  function saveBaseline() {
    setBaseline(design);
    setNotice({ text: "已将当前方案存为基准。" });
  }

  const zoneProps = { region, settings, onRegion: changeRegion, onSettings: changeSettings };
  const stats = mode === "unit"
    ? [
      { label: "展开尺寸", value: settings.height + " × " + settings.width, unit: "mm" },
      { label: "当前山折角", value: Number(unitAngle.toFixed(2)) + "°" },
      { label: "当前高度", value: unitPose.height.toFixed(2), unit: "mm" },
    ]
    : [
      { label: "单元数", value: String(layout.cells.length) },
      { label: hasPress ? "当前高度" : "初始高度", value: layout.cells.length ? (home - travel).toFixed(2) : "—", unit: layout.cells.length ? "mm" : undefined },
      { label: "可用行程", value: report?.maxStroke.toFixed(2) ?? "—", unit: report ? "mm" : undefined },
    ];

  return (
    <WorkbenchShell {...bindings} mode={mode} onMode={changeMode} onSave={saveScheme}
      edition="Water Bomb / 独立单元" footer="独立单元模型 · 位移控制"
      exports={[
        { format:"svg", label:"单元折痕 SVG", run:()=>exportFile("svg") },
        { format:"obj", label:"整底模型 OBJ", run:()=>exportFile("obj") },
      ]}
    >
        <Viewport frame={frame} title={mode === "unit" ? "单元模型" : "整底模型"}
          subtitle={mode === "unit" ? REGION_NAME[region] + " · " + (selected?.id ?? "参数样件")
            : "概念右脚 · " + design.sole.length + " × " + design.sole.width + " mm"}
          view={view} onView={setView} onPick={pickModule} onInspect={() => changeMode("unit")} stats={stats}
          pressLabel={hasPress && layout.cells.length ? "压板下移 " + millimetres(travel) : undefined}/>
        <aside className="inspector" aria-label="参数与结果">
          <div className="legacy-banner"><span>已打开第 1 版方案</span>
            <button className="button" onClick={()=>onUpgrade(design.sole)}>使用共边模板</button>
            <button className="button" onClick={()=>onSolid(design.sole)}>转为块状 v3</button></div>
          {mode === "layout" && <>
            <LayoutControls design={design} layout={layout} {...zoneProps} onSole={changeSole}/>
            {report?.limit.kind === "initial" && <LimitMessage report={report} poses={poses} onLocate={() => {
              locateContact(); setMode("press");
            }}/>}
          </>}
          {mode === "unit" && <UnitControls {...zoneProps}
            angle={unitAngle} onPreview={setPreviewFold} cellLabel={selected?.id ?? "参数样件"}/>}
          {mode === "press" && <PressControls value={travel} report={report} poses={poses}
            onPress={setRequestedTravel} onLocate={locateContact} atLimit={atLimit}/>}
          {mode === "compare" && <CompareControls value={travel} current={report} currentCount={layout.cells.length}
            baseline={baselineLayout ? { report: baselineReport, count: baselineLayout.cells.length } : null}
            onPress={setRequestedTravel} onBaseline={saveBaseline}/>}
        </aside>
    </WorkbenchShell>
  );
}
