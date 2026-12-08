import { useEffect, useRef, useState, type ChangeEvent, type Dispatch, type SetStateAction } from "react";
import { Box, Camera, FileUp, RotateCcw } from "lucide-react";
import { download } from "../files.ts";
import { WorkbenchShell, type WorkbenchBindings } from "../WorkbenchShell.tsx";
import { disposeAssetScene, loadCmfScene, readCmfAsset } from "./cmfAsset.ts";
import {
  CMF_VIEWS, FINISHES, KNIT_PRESETS, MATERIALS, VARIANT_IDS, attachSuperA, canAttachSuperA, FOLD_NAMES, shoeFold,
  cmfMaterialsCsv, isUpperRegion, newCmfProject, variantTitle, writeCmfProject,
  type CmfAsset, type CmfAssignment, type CmfProject, type CmfRegion,
  type FinishPreset, type MaterialPreset, type VariantId,
} from "./cmfProject.ts";
import type { FoldEntry } from "./cmfCatalog.ts";
import { createCmfViewer, type CmfViewer } from "./cmfViewer.ts";
import "./cmf.css";

function ColorInput({ color, onChange, label = "颜色" }: {
  color: string; onChange: (color: string) => void; label?: string;
}) {
  const [draft, setDraft] = useState({ fromColor: color, value: color });
  const text = draft.fromColor === color ? draft.value : color;
  return <div className="cmf-color">
    <input type="color" aria-label={"选取" + label} value={color} onChange={event => {
      const value = event.target.value;
      setDraft({ fromColor: value, value });
      onChange(value);
    }}/>
    <input aria-label={label + " HEX"} maxLength={7} spellCheck={false} value={text}
      onChange={event => {
        const value = event.target.value;
        const valid = /^#[a-f\d]{6}$/i.test(value);
        setDraft({ fromColor: valid ? value.toLowerCase() : color, value });
        if (valid) onChange(value.toLowerCase());
      }} onBlur={() => setDraft({ fromColor: color, value: color })} />
  </div>;
}

function firstRegion(regions: CmfRegion[]) {
  return regions.find(isUpperRegion) ?? regions[0];
}

function Slider({ label, value, onChange, min = 0, max = 1, step = .01, display }: {
  label: string; value: number; onChange: (number: number) => void;
  min?: number; max?: number; step?: number; display?: string;
}) {
  return <label className="cmf-field cmf-range">
    <span>{label}<output>{display ?? Math.round(value * 100) + "%"}</output></span>
    <input type="range" aria-label={label} min={min} max={max} step={step} value={value}
      onChange={event => onChange(event.target.valueAsNumber)} />
  </label>;
}

function ProcessToggle({ enabled, label, onChange }: {
  enabled: boolean; label: string; onChange: (enabled: boolean) => void;
}) {
  return <label className="cmf-process-toggle">
    <input type="checkbox" checked={enabled} onChange={event => onChange(event.target.checked)} />
    {label}
  </label>;
}

function MaterialEditor({ region, assignment, stableKey, edit }: {
  region: CmfRegion; assignment: CmfAssignment; stableKey: string; edit: (change: Partial<CmfAssignment>) => void;
}) {
  const { knit, film, print } = assignment;
  const trim = region.kind === "trim";
  return <>
    <fieldset className="cmf-fields">
      <legend>{knit ? "配色与织纹" : "外观预览"}</legend>
      <div className="cmf-field">{isUpperRegion(region) ? "基础配色" : "颜色"}
        <ColorInput key={stableKey + "/base"} color={assignment.color} onChange={color => edit({ color })} />
      </div>
      {!trim && <label className="cmf-field">{knit ? "织纹类型" : "材质"}
        <select aria-label={knit ? "织纹类型" : "材质"} value={assignment.material} onChange={event => {
          const material = event.target.value as MaterialPreset;
          edit({ material, repeatMm: MATERIALS[material].repeatMm });
        }}>
          {(knit ? KNIT_PRESETS : ["foam", "weave", "rubber", "film"] as const).map(id =>
            <option key={id} value={id}>{MATERIALS[id].label}</option>)}
        </select>
      </label>}
      {!trim && MATERIALS[assignment.material].bump > 0 && <Slider
        label={knit ? "织纹周期" : "纹理周期"} min={1} max={20} step={0.5} value={assignment.repeatMm}
        display={assignment.repeatMm.toFixed(1) + " mm"} onChange={repeatMm => edit({ repeatMm })} />}
      {knit ? <>
        <Slider label="织纹方向" min={-180} max={180} step={1} value={knit.directionDeg}
          display={knit.directionDeg + "°"} onChange={directionDeg => edit({ knit: { ...knit, directionDeg } })} />
        <Slider label="织纹凹凸" value={knit.relief} onChange={relief => edit({ knit: { ...knit, relief } })} />
      </> : <label className="cmf-field">表面效果
        <select aria-label="表面效果" value={assignment.finish}
          onChange={event => edit({ finish: event.target.value as FinishPreset })}>
          {Object.entries(FINISHES).map(([id, finish]) => <option key={id} value={id}>{finish.label}</option>)}
        </select>
      </label>}
    </fieldset>
    {film && <fieldset className="cmf-fields">
      <legend>覆膜</legend>
      <ProcessToggle label="启用覆膜" enabled={film.enabled} onChange={enabled => edit({ film: { ...film, enabled } })} />
      {film.enabled && <>
        <div className="cmf-field">覆膜罩色
          <ColorInput key={stableKey + "/film"} label="覆膜罩色" color={film.tint}
            onChange={tint => edit({ film: { ...film, tint } })}/>
        </div>
        <Slider label="覆膜罩色强度" value={film.strength} onChange={strength => edit({ film: { ...film, strength } })}/>
        <Slider label="覆膜光泽" value={film.gloss} onChange={gloss => edit({ film: { ...film, gloss } })}/>
      </>}
    </fieldset>}
    {print && <fieldset className="cmf-fields">
      <legend>胶印</legend>
      <ProcessToggle label="启用胶印" enabled={print.enabled} onChange={enabled => edit({ print: { ...print, enabled } })} />
      {print.enabled && <>
        <div className="cmf-field">胶印颜色
          <ColorInput key={stableKey + "/print"} label="胶印颜色" color={print.color}
            onChange={color => edit({ print: { ...print, color } })}/>
        </div>
        <Slider label="胶印光泽" value={print.gloss} onChange={gloss => edit({ print: { ...print, gloss } })}/>
        <Slider label="胶印凸感" value={print.relief} onChange={relief => edit({ print: { ...print, relief } })}/>
      </>}
    </fieldset>}
  </>;
}

export function CmfWorkbench({ project, onProject, bindings, assemblies, forms, onChooseForm, initialRegion, initialVariant }: {
  project: CmfProject;
  onProject: Dispatch<SetStateAction<CmfProject>>;
  bindings: WorkbenchBindings;
  assemblies: readonly CmfAsset[];
  forms: readonly FoldEntry[];
  onChooseForm: (asset: CmfAsset) => void;
  initialRegion?: string;
  initialVariant?: VariantId;
}) {
  const [selection, setSelection] = useState({
    variant: initialVariant ?? "A", region: initialRegion ?? firstRegion(project.asset.manifest.regions).id,
  });
  const [importing, setImporting] = useState(false);
  const [shapeAsset, setShapeAsset] = useState<CmfAsset | null>(null);
  const [state, setState] = useState<{ key: string; error?: string } | null>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const viewer = useRef<CmfViewer | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const importRequest = useRef(0);
  const current = useRef(project);
  current.current = project;

  const { asset } = project;
  const { manifest } = asset;
  const { length, width, height } = manifest.dimensionsMm;
  const whole = manifest.version === 2;
  const fold = shoeFold(manifest);
  const compareForms = shapeAsset === asset;
  const previewKey = compareForms ? "forms" : manifest.sha256;
  const compatibleAssembly = assemblies.find(assembly => canAttachSuperA(project, assembly));
  const region = manifest.regions.find(item => item.id === selection.region) ?? firstRegion(manifest.regions);
  const showingUpper = isUpperRegion(region);
  const displayedRegions = manifest.regions.filter(item => isUpperRegion(item) === showingUpper);
  const prefix = (whole ? "super-a-cmf-" : "water-bomb-cmf-") + manifest.revision;
  const title = compareForms ? "SUPER A 三款形态对照" : whole ?
    (fold ? "SUPER A " + FOLD_NAMES[fold] + "整鞋对比" : "SUPER A 整鞋对比") : "鞋底方案对比";
  const variant = selection.variant;
  const recipe = project.variants[variant];
  const assignment = recipe.assignments[region.id];
  const ready = state?.key === previewKey && !state.error;
  const error = state?.key === previewKey ? state.error : undefined;

  useEffect(() => () => { importRequest.current++; }, []);
  useEffect(() => {
    let live = true;
    setState(null);
    const assets = compareForms ? forms.map(form => form.asset) : [asset];
    Promise.allSettled(assets.map(loadCmfScene)).then(results => {
      const scenes = results.flatMap(result => result.status === "fulfilled" ? [result.value] : []);
      if (!live || !viewport.current) {
        scenes.forEach(disposeAssetScene);
        return;
      }
      try {
        for (const result of results) if (result.status === "rejected") throw result.reason;
        viewer.current = createCmfViewer(viewport.current, compareForms ? {
          kind: "forms",
          entries: forms.map(({ label, asset }, i) => ({ label, revision: asset.manifest.revision, scene: scenes[i] })),
          assignments: newCmfProject(forms[0].asset).variants.A.assignments,
        } : {
          kind: "cmf",
          scene: scenes[0],
          onPick: (variant, region) => setSelection({ variant, region }),
        }, current.current);
        setState({ key: previewKey });
      } catch (error) {
        scenes.forEach(disposeAssetScene);
        setState({ key: previewKey, error: error instanceof Error ? error.message : "无法载入分区模型。" });
      }
    });
    return () => {
      live = false;
      viewer.current?.dispose();
      viewer.current = null;
    };
  }, [asset, compareForms, forms, previewKey]);
  useEffect(() => viewer.current?.update(project), [project]);

  function edit(change: Partial<CmfAssignment>) {
    onProject(current => {
      const active = current.variants[variant];
      return { ...current, variants: { ...current.variants, [variant]: {
        ...active, assignments: { ...active.assignments, [region.id]: { ...active.assignments[region.id], ...change } },
      } } };
    });
  }

  async function importAsset(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = "";
    if (!files.length) return;
    const request = ++importRequest.current;
    setImporting(true);
    try {
      const asset = await readCmfAsset(files);
      if (request !== importRequest.current) return;
      setShapeAsset(null);
      onProject(newCmfProject(asset));
      setSelection({ variant: "A", region: firstRegion(asset.manifest.regions).id });
      bindings.setNotice({ text: "已导入几何 " + asset.manifest.revision + "，并载入默认配色。" });
    } catch (error) {
      if (request === importRequest.current) {
        bindings.setNotice({ error: true, text: error instanceof Error ? error.message : "无法导入材质分区资产。" });
      }
    } finally {
      if (request === importRequest.current) setImporting(false);
    }
  }

  function save() {
    const saved = project.journey ? { ...project, journey: { ...project.journey, variant, editorRegion: region.id } } : project;
    download(prefix + ".json", writeCmfProject(saved), "application/json");
    bindings.setNotice({ text: "已保存 A/B 方案和 GLB，可离线重开。" });
  }

  async function exportComparison() {
    if (!viewer.current) return;
    try {
      const png = await viewer.current.comparisonPng();
      const filename = compareForms ? "super-a-fold-comparison.png" : prefix + "-compare.png";
      download(filename, png, "image/png");
      bindings.setNotice({ text: compareForms ? "已导出三款形态对照图。" : "已导出 CMF 对比图。" });
    } catch (error) {
      bindings.setNotice({ error: true, text: error instanceof Error ? error.message : "无法导出对比图。" });
    }
  }

  function applyUpper() {
    if (!compatibleAssembly) return;
    onProject(attachSuperA(project, compatibleAssembly));
    setSelection(current => ({ ...current, region: firstRegion(compatibleAssembly.manifest.regions).id }));
    bindings.setNotice({ text: "已接入 SUPER A 鞋面，带入两套鞋底配方。" });
  }

  function chooseComponent(upper: boolean) {
    const next = manifest.regions.find(item => isUpperRegion(item) === upper);
    if (next && upper !== showingUpper) setSelection(current => ({ ...current, region: next.id }));
  }

  function chooseForm(next: CmfAsset) {
    importRequest.current++;
    setImporting(false);
    setShapeAsset(null);
    onChooseForm(next);
  }

  return <WorkbenchShell {...bindings} mode={null} edition={whole || compareForms ? "SUPER A · 整鞋 CMF" : "Water Bomb · CMF 评审"}
    footer={compareForms ? "SUPER A · 三款形态对照" : fold ? "SUPER A " + FOLD_NAMES[fold] + " · 形态与工艺评审" :
      whole ? "SUPER A · 整鞋材质与工艺预览" : manifest.source.variant + " · 材质与工艺预览"}
    onSave={compareForms ? undefined : save}
    exports={compareForms ? [
      { format: "png", label: "三款形态对照 PNG", run: exportComparison, disabled: !ready },
    ] : [
      { format: "png", label: "A/B 对比图 PNG", run: exportComparison, disabled: !ready },
      { format: "csv", label: "分区用料表 CSV", run: () => {
        download(prefix + "-materials.csv", cmfMaterialsCsv(project), "text/csv;charset=utf-8");
        bindings.setNotice({ text: "已导出两套方案的分区用料表。" });
      } },
    ]}>
    <section className={"cmf-review" + (compareForms ? " cmf-shapes" : "")} aria-label={title}>
      <div className="cmf-review-head">
        <div>
          <h2>{title}</h2>
          <p className="cmf-geometry">
            <Box size={14} aria-hidden="true" />
            {compareForms ? <><span>280 × 105 mm</span><span>共用鞋面与海蓝配方</span></> :
              <><span className="technical">{manifest.assembly ? manifest.assembly.upperRevision + " / " +
                manifest.assembly.soleRevision : manifest.revision}</span>
                <span>{[length, width, height].map(value => Number(value.toFixed(3))).join(" × ")} mm</span></>}
          </p>
        </div>
        <input className="visually-hidden" type="file" accept=".glb,.json" multiple tabIndex={-1}
          ref={fileInput} aria-label="选择 GLB 和分区表" onChange={importAsset}/>
        {!compareForms && <div className="cmf-asset-actions">
          {compatibleAssembly && <button className="button" onClick={applyUpper}>接入 SUPER A 鞋面</button>}
          <button className="button cmf-import" onClick={() => fileInput.current?.click()} disabled={importing}
            title="同时选择 GLB 和对应的分区表 JSON"><FileUp size={15} />{importing ? "正在核对" : "导入资产"}</button>
        </div>}
      </div>
      <nav className="cmf-fold-nav" aria-label="折纸构型">
        {forms.map(form => <button type="button" className="button" key={form.key}
          aria-pressed={!compareForms && (manifest.sha256 === form.asset.manifest.sha256 ||
            project.journey?.fold === form.key)}
          onClick={() => chooseForm(form.asset)}>{form.label}</button>)}
        <button type="button" className="button cmf-compare-forms" aria-pressed={compareForms}
          onClick={() => {
            if (!compareForms && project.view === "upperDetail") onProject(current => ({ ...current, view: "lateral" }));
            setShapeAsset(compareForms ? null : asset);
          }}>三款同色对照</button>
      </nav>
      <div className="cmf-viewbar">
        <nav aria-label="共享视角" className="cmf-views">
          {CMF_VIEWS.filter(view => compareForms || whole || view.id !== "upperDetail").map(view => <button key={view.id} className="button" aria-pressed={project.view === view.id}
            onClick={() => {
              if (project.view === view.id) viewer.current?.resetView();
              else onProject(current => ({ ...current, view: view.id }));
            }}>{view.label}</button>)}
        </nav>
        <button className="button icon-button" aria-label="重置视角" title="重置视角"
          onClick={() => viewer.current?.resetView()}><RotateCcw size={15} /></button>
      </div>
      <div className="cmf-stage">
        <div className="cmf-viewport" aria-busy={!ready && !error}>
          <div className="cmf-canvas" ref={viewport} />
          <div className="cmf-tile-labels">
            {compareForms ? forms.map(form => <div className="cmf-tile" key={form.key}>
              <button className="cmf-tile-title" onClick={() => chooseForm(form.asset)}>
                <span>{form.label} · CMF</span>
              </button>
            </div>) : VARIANT_IDS.map(id => <div className="cmf-tile" key={id}>
              <button className="cmf-tile-title" aria-pressed={variant === id}
                onClick={() => setSelection(current => ({ ...current, variant: id }))}>
                <span className="cmf-letter">{id}</span><span>{variantTitle(project, id)}</span>
              </button>
            </div>)}
          </div>
          {!ready && <div className={error ? "cmf-preview-status cmf-error" : "cmf-preview-status"}
            role={error ? "alert" : "status"}>{error ?? "正在载入分区模型"}</div>}
        </div>
      </div>
      <div className="cmf-view-footer">
        <span><Camera size={14} /> 同步相机与中性棚拍光</span>
        <span>{compareForms ? "拖动同步旋转 · 滚轮同步缩放" : "拖动旋转 · 滚轮缩放 · 点击部位编辑"}</span>
      </div>
      {!compareForms && <table className="cmf-summary">
        <thead><tr><th scope="col">部位</th><th scope="col">A</th><th scope="col">B</th></tr></thead>
        <tbody>{displayedRegions.map(item => <tr key={item.id}>
          <th scope="row">{item.label}</th>
          {VARIANT_IDS.map(id => {
            const entry = project.variants[id].assignments[item.id];
            return <td key={id}><button
              aria-label={"编辑 " + id + " " + item.label}
              aria-pressed={variant === id && region.id === item.id}
              onClick={() => setSelection({ variant: id, region: item.id })}>
              <i className="cmf-swatch" aria-hidden="true" style={{ background: entry.color }} />
              <span className="technical">{entry.color.toUpperCase()}</span>
              <span className="cmf-summary-finish">{entry.knit ? MATERIALS[entry.material].label : FINISHES[entry.finish].label}</span>
            </button></td>;
          })}
        </tr>)}</tbody>
      </table>}
    </section>
    {!compareForms && <aside className="cmf-inspector" aria-label="分区材质编辑">
      <div className="cmf-inspector-head">
        <h2>分区材质</h2>
        <div className="cmf-switch" role="group" aria-label="编辑方案">
          {VARIANT_IDS.map(id => <button key={id} aria-label={"编辑方案 " + id} aria-pressed={variant === id}
            onClick={() => setSelection(current => ({ ...current, variant: id }))}>{id}</button>)}
        </div>
      </div>
      <label className="cmf-field cmf-name">方案名称
        <input maxLength={40} value={recipe.name} onChange={event => {
          const name = event.target.value;
          onProject(current => ({ ...current,
            variants: { ...current.variants, [variant]: { ...current.variants[variant], name } } }));
        }} />
      </label>
      {whole && <div className="cmf-components" role="group" aria-label="编辑部件">
        <button aria-pressed={showingUpper} onClick={() => chooseComponent(true)}>鞋面</button>
        <button aria-pressed={!showingUpper} onClick={() => chooseComponent(false)}>鞋底</button>
      </div>}
      <div className="cmf-zones" role="group" aria-label="选择材质分区">
        {displayedRegions.map(item => <button key={item.id} aria-pressed={region.id === item.id}
          onClick={() => setSelection(current => ({ ...current, region: item.id }))}>
          <i className="cmf-swatch" aria-hidden="true" style={{ background: recipe.assignments[item.id].color }} />
          {item.label}
        </button>)}
      </div>
      <div className="cmf-controls">
        <MaterialEditor region={region} assignment={assignment} edit={edit}
          stableKey={variant + "/" + region.id + "/" + manifest.sha256} />
        <details className="cmf-handoff-card" key={whole ? "whole" : "sole"} open={!whole}>
          <summary>制样记录</summary>
          <div className="cmf-handoff">
          <label className="cmf-field">材料编号
            <input maxLength={80} value={assignment.materialCode} placeholder="供应商或内部材料编号"
              onChange={event => edit({ materialCode: event.target.value })} />
          </label>
          <label className="cmf-field">表面工艺
            <input maxLength={120} value={assignment.process} placeholder="例如 模压哑光"
              onChange={event => edit({ process: event.target.value })} />
          </label>
          <label className="cmf-field">实物样号
            <input maxLength={80} value={assignment.sampleId} placeholder="填写对应色板或材料样"
              onChange={event => edit({ sampleId: event.target.value })} />
          </label>
          </div>
        </details>
      </div>
    </aside>}
  </WorkbenchShell>;
}

