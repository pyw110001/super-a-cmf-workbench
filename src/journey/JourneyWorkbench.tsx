import { useEffect, useId, useRef, useState } from "react";
import { ArrowRight, Crosshair, Layers3, RotateCcw } from "lucide-react";
import { WorkbenchShell, type WorkbenchBindings } from "../WorkbenchShell.tsx";
import { download } from "../files.ts";
import { disposeAssetScene, loadCmfScene } from "../cmf/cmfAsset.ts";
import { FOLD_ENTRIES, WIDE_WATERBOMB } from "../cmf/cmfCatalog.ts";
import {
  VARIANT_IDS, variantTitle, writeCmfProject,
  type CmfAsset, type CmfProject, type JourneyStep, type VariantId,
} from "../cmf/cmfProject.ts";
import { createCmfViewer, type CmfViewer } from "../cmf/cmfViewer.ts";
import { FEATURE_LABELS, WATERBOMB_TRACES, type GhTrace } from "./journeyData.ts";
import "./journey.css";

const OPENINGS = [
  { label: "基准 1.00×", asset: FOLD_ENTRIES[0].asset },
  { label: "放宽 1.12×", asset: WIDE_WATERBOMB },
] as const;

const STEPS = [
  ["sketch", "折痕与定位"],
  ["solid", "实体与剖面"],
  ["cmf", "整鞋 CMF"],
] as const;

function FoldSketch({ trace }: { trace: GhTrace }) {
  const elements = trace.feature.sketch;
  return <svg viewBox="0 0 360 142" aria-hidden="true" className="journey-crease">
    {trace.fold === "waterbomb" && <>
      <path data-sketch={elements[0]} className="sketch-sheet" d="M23 42 54 24 125 24 179 37 231 24 302 24 337 42
        306 63 269 75 218 65 179 60 139 65 90 75 52 63Z" />
      <path data-sketch={elements[1]} className="sketch-sheet" d="M23 108 52 86 90 75 139 85 179 90
        218 85 269 75 306 86 337 108 302 126 231 126 179 113 125 126 54 126Z" />
      <path className="sketch-fold" d="M23 42 90 75 54 24 M125 24 90 75 179 37 269 75 231 24 M302 24 269 75 337 42
        M23 108 90 75 54 126 M125 126 90 75 179 113 269 75 231 126 M302 126 269 75 337 108" />
      <path className="sketch-valley" d="M54 24 52 63 M125 24 139 65 M231 24 218 65 M302 24 306 63
        M54 126 52 86 M125 126 139 85 M231 126 218 85 M302 126 306 86" />
      <path data-sketch={elements[4]} className="sketch-window" d="M96 75 139 65 179 60 218 65 263 75 218 85 179 90 139 85Z" />
      <circle data-sketch={elements[2]} className="sketch-pin" cx="90" cy="75" r="4" />
      <circle data-sketch={elements[3]} className="sketch-pin" cx="269" cy="75" r="4" />
    </>}
    {trace.fold === "miura" && elements.map((element, index) =>
      <g data-sketch={element} key={element} transform={"translate(" + (30 + index * 99) + " 12)"}>
        <path className="sketch-sheet" d="M0 34 98 17 69 63 98 106 0 121 28 76Z" />
        <path className="sketch-fold" d="M0 34 69 63 28 76 98 106 M28 76 98 17" />
        <path className="sketch-valley" d="M0 34 24 61 85 38 M0 121 69 63" />
        <path className="sketch-window" d="M35 64 69 58 60 73 26 81Z" />
      </g>
    )}
    {trace.fold === "yoshimura" && <>
      {[{ x: 14, id: elements[1] }, { x: 241, id: elements[0] }].map(({ x, id }) =>
        <g key={id} data-sketch={id} transform={"translate(" + x + " 31)"}>
          <path className="sketch-sheet" d="M0 36 22 5 80 1 105 32 83 70 24 75Z" />
          <path className="sketch-fold" d="M0 36 52 39 22 5 M80 1 52 39 105 32 M83 70 52 39 24 75" />
          <path className="sketch-valley" d="M22 5 83 70 M80 1 24 75" />
        </g>)}
      <path data-sketch={elements[2]} className="sketch-sheet" fillRule="evenodd"
        d="M112 109 164 40 194 40 247 109Z M151 92 178 55 182 55 209 92Z" />
      <path className="sketch-fold" d="M113 109 151 92 M194 40 182 55 M247 109 209 92" />
    </>}
  </svg>;
}

function Footprint({ trace }: { trace: GhTrace }) {
  const clip = useId();
  const outline = [
    ...trace.rim.map(([x, , , lateral]) => [x, lateral]),
    ...trace.rim.slice().reverse().map(([x, , medial]) => [x, medial]),
  ].map(([x, z]) => x + "," + z).join(" ");
  const [start, end] = trace.feature.footprintX;
  return <svg viewBox="-8 -61 296 122" role="img" aria-label="鞋底俯视定位，外侧在下，鞋头向右">
    <defs><clipPath id={clip}><polygon points={outline} /></clipPath></defs>
    <line x1="0" y1="0" x2="280" y2="0" className="journey-centerline" />
    <polygon points={outline} className="journey-shoe-outline" />
    <g clipPath={"url(#" + clip + ")"}>
      <rect x={start} width={end - start} y="11" height="46" className="journey-foot-region" />
      <line x1="0" y1="20" x2="280" y2="20" className="journey-section-line" />
    </g>
    {trace.measurement && <g className="journey-probe-callout" role="img"
      aria-label={`腰窗净高 ${trace.measurement.clearanceMm.toFixed(3)} 毫米`}>
      <path d={`M${trace.measurement.xMm} ${-trace.measurement.yMm} l12 -21 h9`} />
      <circle cx={trace.measurement.xMm} cy={-trace.measurement.yMm} r="3.1" className="sketch-pin" />
      <rect x={trace.measurement.xMm + 20} y="-10" width="72" height="16" rx="3" />
      <text x={trace.measurement.xMm + 25} y="0.7">腰窗 {trace.measurement.clearanceMm.toFixed(3)} mm</text>
    </g>}
    <path className="journey-centerline" d="M0 -53V-45 M0 -49H280 M280 -53V-45" />
    <text className="journey-svg-label" textAnchor="middle" x="140" y="-52">280 mm</text>
    <text className="journey-svg-label" textAnchor="end" x="280" y="58">鞋头 +X →</text>
  </svg>;
}

function sectionPaths(trace: GhTrace, parts: readonly string[], active: boolean) {
  return trace.section.flatMap(({ part, paths }) => {
    const tracked = parts.includes(part);
    if (!active && !tracked) return [];
    return paths.map((points, index) => <polyline key={part + "-" + index}
      className={active ? (tracked ? "section-track" : "section-context") : "section-alternative"}
      points={points.map(([x, z]) => x + "," + (-z)).join(" ")} />);
  });
}

function Section({ trace }: { trace: GhTrace }) {
  const probe = trace.measurement;
  const [x0, x1] = trace.feature.footprintX;
  const clip = useId();
  if (!probe) {
    return <div className="journey-section">
      <div className="journey-minihead"><span>GH 纵剖</span><span className="technical">Y −20 mm</span></div>
      <svg viewBox={`${x0 - 9} -50 ${x1 - x0 + 18} 54`} role="img" aria-label="追踪部位在 Y 负二十毫米的 GH 实际剖面">
        <defs><clipPath id={clip}><rect x={x0 - 9} y="-50" width={x1 - x0 + 18} height="54" /></clipPath></defs>
        <g clipPath={"url(#" + clip + ")"}>{sectionPaths(trace, trace.feature.parts, true)}</g>
      </svg>
    </div>;
  }
  const [baseline, wide] = WATERBOMB_TRACES;
  const compare = trace.sha256 === baseline.sha256 ? wide : baseline;
  const from = probe.xMm - 9, cropWidth = 18;
  const mid = (probe.lowerMm + probe.upperMm) / 2;
  const cropTop = -mid - 5.5, cropHeight = 11;
  return <div className="journey-section journey-window-section">
    <div className="journey-minihead">
      <span>腰窗净高<span className="journey-probe-label"> · GH 纵剖</span></span>
      <span className="technical">X {probe.xMm} / Y {probe.yMm} mm</span>
    </div>
    <div className="journey-probe">
      <svg viewBox={`${from} ${cropTop} ${cropWidth} ${cropHeight}`} role="img"
        aria-label={`同一测点，基准净高 ${baseline.measurement!.clearanceMm.toFixed(3)} 毫米，放宽净高 ${wide.measurement!.clearanceMm.toFixed(3)} 毫米`}>
        <defs><clipPath id={clip}><rect x={from} y={cropTop} width={cropWidth} height={cropHeight} /></clipPath></defs>
        <g clipPath={"url(#" + clip + ")"}>
          {sectionPaths(trace, trace.feature.parts, true)}
          {sectionPaths(compare, compare.feature.parts, false)}
          <line className="journey-probe-axis" x1={probe.xMm} x2={probe.xMm} y1={cropTop} y2={cropTop + cropHeight} />
          <path className="journey-probe-dimension" d={`M${probe.xMm} ${-probe.upperMm}V${-probe.lowerMm}
            M${probe.xMm - 0.45} ${-probe.upperMm}h0.9 M${probe.xMm - 0.45} ${-probe.lowerMm}h0.9`} />
        </g>
      </svg>
      <div className="journey-readings">
        {WATERBOMB_TRACES.map((caseTrace, index) => <div key={caseTrace.sha256}
          className="journey-reading" data-current={caseTrace.sha256 === trace.sha256}>
          <small>{OPENINGS[index].label}</small>
          <strong className="technical">{caseTrace.measurement!.clearanceMm.toFixed(3)} <span>mm</span></strong>
        </div>)}
      </div>
    </div>
  </div>;
}

export function JourneyWorkbench({ project, trace, bindings, onFold, onGeometry, onStep, onVariant, onEdit }: {
  project: CmfProject;
  trace: GhTrace;
  bindings: WorkbenchBindings;
  onFold: (asset: CmfAsset) => void;
  onGeometry: (asset: CmfAsset) => void;
  onStep: (step: JourneyStep) => void;
  onVariant: (variant: VariantId) => void;
  onEdit: () => void;
}) {
  const { asset } = project;
  const step = project.journey?.step ?? "sketch";
  const feature = FEATURE_LABELS[trace.fold];
  const region = asset.manifest.regions.find(item => item.id === trace.feature.editorRegion)!;
  const variant = project.journey?.variant ?? "A";
  const [highlighted, setHighlighted] = useState(true);
  const [status, setStatus] = useState<{ asset: CmfAsset; error?: string } | null>(null);
  const solidHost = useRef<HTMLDivElement>(null);
  const cmfHost = useRef<HTMLDivElement>(null);
  const viewers = useRef<{ solid: CmfViewer; cmf: CmfViewer } | null>(null);
  const display = useRef({ project, variant, highlighted });
  display.current = { project, variant, highlighted };
  const error = status?.asset === asset ? status.error : undefined;
  const ready = status?.asset === asset && !error;

  useEffect(() => {
    let current = true;
    let scene: Awaited<ReturnType<typeof loadCmfScene>> | undefined;
    let solid: CmfViewer | undefined;
    let cmf: CmfViewer | undefined;
    setStatus(null);
    loadCmfScene(asset).then(group => {
      if (!current) {
        disposeAssetScene(group);
        return;
      }
      scene = group;
      if (!solidHost.current || !cmfHost.current) return;
      const { project, variant, highlighted } = display.current;
      const viewing = { ...project, view: "lateral" } as const;
      const options = { kind: "preview", scene: group, ranges: trace.ranges, variant, highlighted } as const;
      solid = createCmfViewer(solidHost.current, { ...options, detail: true }, viewing);
      cmf = createCmfViewer(cmfHost.current, { ...options, detail: false }, viewing);
      viewers.current = { solid, cmf };
      setStatus({ asset });
    }).catch(error => {
      if (!current) return;
      solid?.dispose();
      cmf?.dispose();
      solid = cmf = undefined;
      if (scene) disposeAssetScene(scene);
      scene = undefined;
      setStatus({ asset, error: error instanceof Error ? error.message : "无法载入设计演进网格。" });
    });
    return () => {
      current = false;
      viewers.current = null;
      solid?.dispose();
      cmf?.dispose();
      if (scene) disposeAssetScene(scene);
    };
  }, [asset, trace]);

  useEffect(() => {
    viewers.current?.solid.setPreview(variant, highlighted);
    viewers.current?.cmf.setPreview(variant, highlighted);
  }, [variant, highlighted]);

  function focus() {
    setHighlighted(true);
    viewers.current?.solid.resetView();
    viewers.current?.cmf.resetView();
    onStep("solid");
  }

  function save() {
    download("super-a-journey-" + asset.manifest.revision + ".json", writeCmfProject(project), "application/json");
    bindings.setNotice({ text: "已保存当前部位、几何和两套配方。" });
  }

  const previewStatus = !ready && <div className={"cmf-preview-status" + (error ? " cmf-error" : "")}
    role={error ? "alert" : "status"}>{error ?? "正在载入 GH 网格"}</div>;
  return <WorkbenchShell {...bindings} mode={null} edition="SUPER A · 折纸鞋履"
    footer="SUPER A · 设计演进" exports={[]} onSave={save}>
    <section className="journey" aria-label="设计演进" data-revision={trace.revision} data-feature={trace.feature.id}>
      <header className="journey-head">
        <div>
          <h2>从折痕到整鞋</h2>
          <p>{feature.summary}</p>
        </div>
        <div className="journey-folds" role="group" aria-label="折纸构型">
          {FOLD_ENTRIES.map(form => <button type="button" key={form.key} aria-pressed={form.key === trace.fold}
            onClick={() => onFold(form.asset)}>
            <strong>{form.label}</strong><span>{FEATURE_LABELS[form.key].english}</span>
          </button>)}
        </div>
      </header>

      <div className="journey-trackbar">
        <span className="journey-tracked"><Crosshair size={16} />追踪部位 <strong>{feature.name}</strong></span>
        {trace.measurement && <div className="journey-opening">
          <span>腰窗开度</span>
          <div role="group" aria-label="水雷折腰窗开度">
            {OPENINGS.map(({ label, asset }) => <button key={label} type="button"
              aria-pressed={asset.manifest.sha256 === trace.sha256} onClick={() => onGeometry(asset)}>{label}</button>)}
          </div>
        </div>}
        <button type="button" className="journey-highlight" aria-pressed={highlighted}
          onClick={() => setHighlighted(value => !value)}><span />模型高亮</button>
      </div>

      <nav className="journey-mobile" aria-label="演进步骤">
        {STEPS.map(([id, label], index) => <button type="button" key={id} aria-pressed={step === id}
          onClick={() => onStep(id)}><span>{index + 1}</span>{label}</button>)}
      </nav>

      <div className="journey-panels">
        <section className="journey-card" data-active={step === "sketch"} aria-label="折痕与鞋底定位">
          <div className="journey-card-head">
            <span className="journey-step technical">01</span><h3>折痕与定位</h3>
            <ArrowRight size={17} className="journey-next-icon" aria-hidden="true" />
          </div>
          <div className="journey-drawings">
            <div className="journey-minihead"><span>折纸母型</span><span>折法示意</span></div>
            <button type="button" className="journey-sketch-button"
              aria-label={"定位" + feature.name} onClick={focus}><FoldSketch trace={trace} /></button>
            <div className="journey-minihead"><span>鞋底转译位置</span><span>实际接缝轮廓</span></div>
            <Footprint trace={trace} />
          </div>
          <div className="journey-card-foot">
            <button className="button journey-locate" onClick={focus}><Crosshair size={16} />定位到实体<ArrowRight size={15} /></button>
          </div>
        </section>

        <section className="journey-card" data-active={step === "solid"} aria-label="局部实体与剖面">
          <div className="journey-card-head">
            <span className="journey-step technical">02</span><h3>实体与剖面</h3>
            <ArrowRight size={17} className="journey-next-icon" aria-hidden="true" />
          </div>
          <div className="journey-render journey-solid" aria-busy={!ready && !error} data-parts={trace.feature.parts.join(" ")}>
            <div className="cmf-canvas" ref={solidHost} />
            <span className="journey-render-label">GH 局部 · 外侧</span>
            <button type="button" className="button icon-button journey-reset" title="重置实体视角"
              aria-label="重置实体视角" onClick={() => viewers.current?.solid.resetView()}><RotateCcw size={14} /></button>
            {previewStatus}
          </div>
          <Section trace={trace} />
          <div className="journey-card-foot journey-part-list">
            <span>GH 零件</span><strong className="technical">{trace.feature.parts.join(" / ")}</strong>
            <button className="button journey-forward" onClick={() => onStep("cmf")} aria-label="查看整鞋 CMF">
              <ArrowRight size={16} /></button>
          </div>
        </section>

        <section className="journey-card journey-whole" data-active={step === "cmf"} aria-label="整鞋 CMF 预览">
          <div className="journey-card-head">
            <span className="journey-step technical">03</span><h3>整鞋 CMF</h3>
            <div className="cmf-switch" role="group" aria-label="预览 CMF 方案">
              {VARIANT_IDS.map(id => <button type="button" key={id} aria-pressed={variant === id}
                aria-label={"预览方案 " + id} onClick={() => onVariant(id)}>{id}</button>)}
            </div>
          </div>
          <div className="journey-render journey-shoe" aria-busy={!ready && !error} data-region={region.id}>
            <div className="cmf-canvas" ref={cmfHost} />
            <span className="journey-render-label">{variantTitle(project, variant)}</span>
            <button type="button" className="button icon-button journey-reset" title="重置整鞋视角"
              aria-label="重置整鞋视角" onClick={() => viewers.current?.cmf.resetView()}><RotateCcw size={14} /></button>
            {previewStatus}
          </div>
          <div className="journey-material">
            <span><Layers3 size={15} />对应材质分区</span>
            <strong><i style={{ background: project.variants[variant].assignments[region.id].color }} />{region.label}</strong>
          </div>
          <div className="journey-card-foot">
            <button className="button primary journey-edit" disabled={!ready} onClick={onEdit}>用这版做 CMF<ArrowRight size={16} /></button>
          </div>
        </section>
      </div>

      <details className="journey-source">
        <summary><span>当前几何 <strong className="technical">{trace.soleRevision}</strong></span><span>查看部位映射</span></summary>
        <dl>
          <div><dt>GH 定义</dt><dd>{asset.manifest.source.file}</dd></div>
          <div><dt>GH SHA-256</dt><dd className="technical">{trace.sourceSha256}</dd></div>
          <div><dt>鞋底 GLB SHA-256</dt><dd className="technical">{trace.soleSha256}</dd></div>
          <div><dt>整鞋 GLB SHA-256</dt><dd className="technical">{trace.sha256}</dd></div>
          <div><dt>折痕元素</dt><dd className="technical">{trace.feature.sketch.join(" / ")}</dd></div>
        </dl>
        <table>
          <thead><tr><th>GH 零件</th><th>CMF 分区</th><th>GLB 节点内三角面</th></tr></thead>
          <tbody>{trace.ranges.map(range => <tr key={range.node + "/" + range.part}>
            <td className="technical">{range.part}</td>
            <td>{asset.manifest.regions.find(region => region.id === range.region)?.label ?? range.region}</td>
            <td className="technical">{range.start}–{range.start + range.count - 1}</td>
          </tr>)}</tbody>
        </table>
      </details>
    </section>
  </WorkbenchShell>;
}
