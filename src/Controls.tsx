import { useId, useState, type CSSProperties } from "react";
import { ArrowDown, ArrowUp, ChevronDown, Crosshair, Orbit, Plus, RotateCcw } from "lucide-react";
import {
  CELL_RANGES, REGIONS, REGION_NAME, SOLE_RANGES, clamp, maxFold,
  type CellSettings, type Design, type Point2, type Region, type SoleSettings,
} from "./design.ts";
import { creaseDiagram } from "./files.ts";
import type { Layout } from "./layout.ts";
import type { CellPose, MotionReport } from "./simulation.ts";
import { BOUNDARY, MOUNTAINS, VALLEYS } from "./waterbomb.ts";

const decimal = (value: number) => String(Number(value.toFixed(2)));
export const millimetres = (value: number) => value.toFixed(2) + " mm";

interface FieldProps {
  label: string;
  value: number;
  unit: string;
  range: readonly [number, number];
  step?: number;
  compact?: boolean;
  onChange: (value: number) => void;
}

export function NumericField({ label, value, unit, range, step = 1, compact, onChange }: FieldProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const [min, max] = range;
  return (
    <label className={compact ? "field field-compact" : "field"}>
      {!compact && <span>{label}</span>}
      <span className="number-box">
        <input
          aria-label={label}
          type="number"
          inputMode="decimal"
          min={min}
          max={max}
          step={step}
          value={draft ?? decimal(value)}
          onChange={event => {
            const input = event.currentTarget;
            setDraft(input.value);
            if (Number.isFinite(input.valueAsNumber) && input.valueAsNumber >= min && input.valueAsNumber <= max) {
              onChange(input.valueAsNumber);
            }
          }}
          onBlur={event => {
            if (Number.isFinite(event.currentTarget.valueAsNumber)) {
              onChange(clamp(event.currentTarget.valueAsNumber, min, max));
            }
            setDraft(null);
          }}
          onKeyDown={event => {
            if (event.key === "Enter") event.currentTarget.blur();
          }}
        />
        <span className="unit">{unit}</span>
      </span>
    </label>
  );
}

export function Slider({ label, value, range, onChange, step = 1, disabled, valueText }: Pick<FieldProps, "label" | "value" | "range" | "onChange" | "step"> & { disabled?: boolean; valueText?: string }) {
  const [min, max] = range;
  const progress = max > min ? (value - min) / (max - min) * 100 : 0;
  return (
    <input
      className="range"
      type="range"
      aria-label={label}
      aria-valuetext={valueText}
      min={min}
      max={max}
      step={step}
      value={value}
      disabled={disabled}
      style={{ "--progress": progress + "%" } as CSSProperties}
      onChange={event => onChange(event.currentTarget.valueAsNumber)}
    />
  );
}

export function AngleField(props: FieldProps) {
  return (
    <div className="angle-row">
      <span>{props.label}</span>
      <Slider label={props.label + "滑块"} value={props.value} range={props.range} onChange={props.onChange} step={props.step}/>
      <NumericField {...props} compact/>
    </div>
  );
}

export function ZoneTabs({ region, onRegion }: { region: Region; onRegion: (value: Region) => void }) {
  return (
    <div className="seg segmented-fill" role="group" aria-label="鞋底分区">
      {REGIONS.map(zone => (
        <button type="button" key={zone} aria-pressed={zone === region} onClick={() => onRegion(zone)}>
          {REGION_NAME[zone]}
        </button>
      ))}
    </div>
  );
}

export function ZoneMap({ outline, sole, region, breaks = [.25,.60] }: {
    outline: Point2[]; sole: SoleSettings; region: Region; breaks?:readonly [number,number];
}) {
  const shapeId = useId();
  const { length, width } = sole;
  const path = outline.map(([x, y], i) => (i ? "L" : "M") + x.toFixed(3) + "," + (-y).toFixed(3)).join("") + "Z";
  const [x1,x2] = breaks.map(t=>length*t);
  const start = region === "heel" ? 0 : region === "midfoot" ? x1 : x2;
  const end = region === "heel" ? x1 : region === "midfoot" ? x2 : length;
  const labels = [
    { id: "heel", x: x1*.52, y: 0 },
    { id: "midfoot", x: (x1+x2)/2, y: width*.09 },
    { id: "forefoot", x: x2+(length-x2)*.475, y: 2 },
  ] as const;

  return (
    <svg className="zone-map" viewBox={[-10, -width / 2 - 5, length + 20, width + 10].join(" ")}
      role="img" aria-label={"鞋底三区，当前为" + REGION_NAME[region]}>
      <defs><clipPath id={shapeId}><path d={path}/></clipPath></defs>
      <path d={path} fill="var(--paper)"/>
      <g clipPath={"url(#" + shapeId + ")"}>
        <rect x={start} y={-width / 2} width={end - start} height={width} fill="var(--accent-tint)"/>
        {[x1,x2].map(x => <line key={x} x1={x} x2={x} y1={-width / 2} y2={width / 2}
          stroke="var(--muted)" strokeDasharray="3 3" vectorEffect="non-scaling-stroke"/>)}
      </g>
      <path d={path} fill="none" stroke="var(--ink)" strokeWidth="1.2" vectorEffect="non-scaling-stroke"/>
      {labels.map(({ id, x, y }) => <text key={id} x={x} y={y} textAnchor="middle" dominantBaseline="middle"
        className={id === region ? "zone-map-active" : ""}>{REGION_NAME[id]}</text>)}
    </svg>
  );
}

interface EditableZoneProps {
  region: Region;
  settings: CellSettings;
  onRegion: (region: Region) => void;
  onSettings: (patch: Partial<CellSettings>) => void;
}

function BlankFields({ settings, onSettings }: Pick<EditableZoneProps, "settings" | "onSettings">) {
  return (
    <div className="field-pair">
      <NumericField label="展开高度" unit="mm" value={settings.height} range={CELL_RANGES.height}
        onChange={height => onSettings({ height })} step={.5}/>
      <NumericField label="展开宽度" unit="mm" value={settings.width} range={CELL_RANGES.width}
        onChange={width => onSettings({ width })} step={.5}/>
    </div>
  );
}

function MountainAngle({ settings, onSettings }: Pick<EditableZoneProps, "settings" | "onSettings">) {
  return <AngleField label="初始山折角" unit="°" value={settings.fold} range={[0, maxFold(settings)]}
    step={.1} onChange={fold => onSettings({ fold })}/>;
}

export function LayoutControls({ design, layout, region, settings, onRegion, onSettings, onSole }: EditableZoneProps & {
  design: Design; layout: Layout; onSole: (patch: Partial<SoleSettings>) => void;
}) {
  const { sole } = design;
  return (
    <>
      <h2>排布参数</h2>
      <details className="outline-controls">
        <summary>
          <strong>鞋底轮廓</strong>
          <span>{sole.length} × {sole.width} mm</span>
          <ChevronDown size={17}/>
        </summary>
        <div className="outline-fields">
          <NumericField label="鞋底长度" unit="mm" value={sole.length} range={SOLE_RANGES.length} onChange={length => onSole({ length })}/>
          <NumericField label="鞋底宽度" unit="mm" value={sole.width} range={SOLE_RANGES.width} onChange={width => onSole({ width })}/>
          <NumericField label="边缘留量" unit="mm" value={sole.margin} range={SOLE_RANGES.margin} onChange={margin => onSole({ margin })} step={.5}/>
        </div>
      </details>
      <section className="inspector-section zone-section">
        <h3>分区</h3>
        <ZoneTabs region={region} onRegion={onRegion}/>
        <ZoneMap outline={layout.outline} sole={sole} region={region}/>
        <p className="zone-count" role="status">
          {layout.counts[region] > 0
            ? <>{REGION_NAME[region]} <strong data-testid="region-count">{layout.counts[region]}</strong> 个 · {layout.density[region].toFixed(1)} 个/100 cm²</>
            : <span className="attention">{REGION_NAME[region]}放不下完整单元。可缩小单元或边缘留量。</span>}
        </p>
      </section>
      <div key={region}>
        <section className="inspector-section"><BlankFields settings={settings} onSettings={onSettings}/></section>
        <section className="inspector-section angles">
          <MountainAngle settings={settings} onSettings={onSettings}/>
          <AngleField label="旋转方向" unit="°" value={settings.rotation} range={CELL_RANGES.rotation}
            step={1} onChange={rotation => onSettings({ rotation })}/>
        </section>
        <section className="inspector-section">
          <div className="field-pair">
            <NumericField label="纵向中心距" unit="mm" value={settings.pitchX} range={CELL_RANGES.pitchX}
              onChange={pitchX => onSettings({ pitchX })} step={.5}/>
            <NumericField label="横向中心距" unit="mm" value={settings.pitchY} range={CELL_RANGES.pitchY}
              onChange={pitchY => onSettings({ pitchY })} step={.5}/>
          </div>
        </section>
        <section className="inspector-section pattern-row">
          <h3>排列方式</h3>
          <div className="seg segmented-fill" role="group" aria-label="排列方式">
            <button aria-pressed={settings.pattern === "aligned"} onClick={() => onSettings({ pattern: "aligned" })}>对齐</button>
            <button aria-pressed={settings.pattern === "staggered"} onClick={() => onSettings({ pattern: "staggered" })}>错列</button>
          </div>
        </section>
      </div>
    </>
  );
}

function Pattern({ settings }: { settings: CellSettings }) {
  const { width, height } = settings;
  const points = creaseDiagram(settings);
  const lines = (edges: ReadonlyArray<readonly [number, number]>, className: string) => edges.map(([a, b]) =>
    <line key={a + "-" + b} x1={points[a][0]} y1={points[a][1]} x2={points[b][0]} y2={points[b][1]} className={className}/>,
  );
  return (
    <>
      <svg className="pattern-diagram" viewBox={[-9, -5, width + 18, height + 15].join(" ")}
        role="img" aria-label="Water Bomb 展开折痕图，两条山折和四条谷折">
        <rect x="0" y="0" width={width} height={height} fill="var(--surface)"/>
        {lines(BOUNDARY, "pattern-outline")}
        {lines(MOUNTAINS, "pattern-mountain")}
        {lines(VALLEYS, "pattern-valley")}
        <line className="dim-guide" x1="0" x2={width} y1={height + 3} y2={height + 3}/>
        <line className="dim-guide" x1={width + 3} x2={width + 3} y1="0" y2={height}/>
        <path className="dim-guide" d={"M 0," + (height + 1.7) + " v 2.6 M " + width + "," + (height + 1.7) +
          " v 2.6 M " + (width + 1.7) + ",0 h 2.6 M " + (width + 1.7) + "," + height + " h 2.6"}/>
        <text x={width / 2} y={height + 7} textAnchor="middle">{width} mm</text>
        <text transform={"translate(" + (width + 6.2) + " " + height / 2 + ") rotate(-90)"} textAnchor="middle">{height} mm</text>
      </svg>
      <div className="legend">
        <span><i className="legend-mountain"/>山折</span>
        <span><i className="legend-valley"/>谷折</span>
        <span><i/>边界</span>
      </div>
    </>
  );
}

export function UnitControls({ region, settings, onRegion, onSettings, angle, onPreview, cellLabel }: EditableZoneProps & {
  angle: number; onPreview: (angle: number) => void; cellLabel: string;
}) {
  return (
    <>
      <h2>单元折叠</h2>
      <ZoneTabs region={region} onRegion={onRegion}/>
      <section className="inspector-section pattern-section">
        <div className="section-title"><h3>二维折痕</h3><span className="technical">{cellLabel}</span></div>
        <Pattern settings={settings}/>
      </section>
      <section className="inspector-section" key={region}>
        <BlankFields settings={settings} onSettings={onSettings}/>
        <div className="angles unit-angle"><MountainAngle settings={settings} onSettings={onSettings}/></div>
      </section>
      <section className="inspector-section preview-fold">
        <div className="section-title"><h3>折叠预览</h3><output>{decimal(angle)}°</output></div>
        <Slider label="折叠预览" value={angle} range={[0, settings.fold]} step={.1} onChange={onPreview} disabled={!settings.fold}/>
        <div className="slider-endpoints">
          <button className="button subtle" onClick={() => onPreview(0)}><ArrowUp size={15}/>展开</button>
          <button className="button subtle" onClick={() => onPreview(settings.fold)}><ArrowDown size={15}/>初始姿态</button>
        </div>
      </section>
    </>
  );
}

export function Travel({ value, max, onPress }: { value: number; max: number; onPress: (value: number) => void }) {
  return (
    <div className="travel">
      <div className="section-title"><h3>压板位移</h3><output data-testid="compression">{millimetres(value)}</output></div>
      <Slider label="压板位移" valueText={millimetres(value)} value={max > 0 ? value / max * 1000 : 0} range={[0, 1000]} step={1} disabled={max <= 0}
        onChange={fraction => onPress(fraction / 1000 * max)}/>
      <div className="travel-range"><span>0.00 mm</span><span>{millimetres(max)}</span></div>
      <div className="travel-buttons">
        <button className="button" onClick={() => onPress(0)} disabled={value === 0}><RotateCcw size={15}/>释放</button>
        <button className="button primary" onClick={() => onPress(max)} disabled={max <= 0}><ArrowDown size={15}/>压到限位</button>
      </div>
    </div>
  );
}

export function LimitMessage({ report, poses, onLocate, atLimit = false }: {
  report: MotionReport | null; poses: CellPose[]; onLocate: () => void; atLimit?: boolean;
}) {
  if (!report) return <p className="limit-note" role="status">正在检查完整行程…</p>;
  const { kind, at, cellIds } = report.limit;
  if (kind === "empty") return <p className="limit-note attention" role="status">鞋底内暂无模块。请调整排布后再压缩。</p>;
  if (kind === "fold") {
    return <p className="limit-note" role="status">{atLimit
      ? "已到折叠限位，视窗内标出了 " + cellIds.length + " 个达到折角上限的模块。"
      : "当前行程由单元折角上限决定。"}</p>;
  }
  const zones = REGIONS.filter(zone => poses.some(pose => cellIds.includes(pose.cell.id) && pose.cell.region === zone));
  return (
    <div className="contact-note" role="status">
      <strong>{kind === "initial" ? "初始模块相交" : "首次检测到邻块接触"}</strong>
      <span>{zones.map(zone => REGION_NAME[zone]).join("、")} · {millimetres(at)}</span>
      <span className="technical">{cellIds.slice(0,5).join(" / ")}{cellIds.length > 5 ? " 等 " + cellIds.length + " 个" : ""}</span>
      <button className="button subtle" onClick={onLocate}><Crosshair size={15}/>定位模块</button>
    </div>
  );
}

export function PressControls({ value, report, poses, onPress, onLocate, atLimit }: {
  value: number; report: MotionReport | null; poses: CellPose[]; atLimit: boolean;
  onPress: (value: number) => void; onLocate: () => void;
}) {
  return (
    <>
      <h2>压缩模拟</h2>
      <Travel value={value} max={report?.maxStroke ?? 0} onPress={onPress}/>
      <section className="inspector-section">
        <div className="section-title"><h3>各区当前高度</h3><span className="fine">已触及 / 单元数</span></div>
        <div className="zone-stats">
          {REGIONS.map(zone => {
            const inZone = poses.filter(p => p.cell.region === zone);
            const height = Math.max(0, ...inZone.map(p => p.height));
            return <div key={zone} className="zone-stat">
              <span>{REGION_NAME[zone]}</span><strong>{inZone.length ? millimetres(height) : "—"}</strong>
              <span className="muted">{inZone.filter(p => p.engaged).length} / {inZone.length}</span>
            </div>;
          })}
        </div>
      </section>
      <section className="inspector-section">
        <h3>行程判定</h3>
        <LimitMessage report={report} poses={poses} onLocate={onLocate} atLimit={atLimit}/>
      </section>
    </>
  );
}

export function CompareControls({ baseline, current, currentCount, value, onPress, onBaseline }: {
  baseline: { report: MotionReport | null; count: number } | null;
  current: MotionReport | null; currentCount: number; value: number;
  onPress: (value: number) => void; onBaseline: () => void;
}) {
  const previous = baseline?.report;
  const max = previous && current ? Math.min(previous.maxStroke, current.maxStroke) : 0;
  return (
    <>
      <h2>方案对比</h2>
      {baseline ? (
        <>
          <Travel value={value} max={max} onPress={onPress}/>
          <section className="inspector-section">
            <table className="compare-table">
              <thead><tr><th scope="col">指标</th><th scope="col">基准</th><th scope="col">当前</th></tr></thead>
              <tbody>
                <tr><th scope="row">单元数</th><td>{baseline.count}</td><td>{currentCount}</td></tr>
                <tr><th scope="row">初始高度</th><td>{previous ? millimetres(previous.initialHeight) : "—"}</td>
                  <td>{current ? millimetres(current.initialHeight) : "—"}</td></tr>
                <tr><th scope="row">当前高度</th><td>{previous ? millimetres(previous.initialHeight - value) : "—"}</td>
                  <td>{current ? millimetres(current.initialHeight - value) : "—"}</td></tr>
                <tr><th scope="row">可用行程</th><td>{previous ? millimetres(previous.maxStroke) : "—"}</td>
                  <td>{current ? millimetres(current.maxStroke) : "—"}</td></tr>
              </tbody>
            </table>
          </section>
          <button className="button full-width" onClick={onBaseline}><RotateCcw size={16}/>用当前方案更新基准</button>
        </>
      ) : (
        <div className="compare-empty">
          <Orbit size={25}/>
          <p>保存当前方案作为基准。调整排布后，可在相同压板位移下比较两组结果。</p>
          <button className="button primary" onClick={onBaseline}><Plus size={16}/>保存为基准</button>
        </div>
      )}
    </>
  );
}
