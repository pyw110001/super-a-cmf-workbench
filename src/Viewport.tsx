import { useEffect, useRef, useState } from "react";
import { RotateCcw, ScanSearch } from "lucide-react";
import { createViewer, type CameraView, type Ruler, type SceneFrame } from "./viewer.ts";

const VIEWS = [
  ["oblique", "斜视"], ["top", "俯视"], ["side", "侧视"],
] as const;

function RulerOverlay({ ruler }: { ruler: Ruler }) {
  const width = Math.ceil(Math.max(57, ruler.pixels + 24));
  return (
    <svg className="viewport-ruler" width={width} height="77" viewBox={"0 0 " + width + " 77"} aria-hidden="true">
      {ruler.axes.map(({ x, y, name }) => Math.hypot(x, y) > .07 && (
        <g key={name}>
          <line x1="25" y1="31" x2={25 + x * 24} y2={31 - y * 24}/>
          <text x={25 + x * 32} y={32 - y * 32} textAnchor="middle">{name}</text>
        </g>
      ))}
      <path d={"M 9 61 v 6 h " + ruler.pixels + " v -6"}/>
      <text x="9" y="57" textAnchor="start">0</text>
      <text x={9 + ruler.pixels} y="57" textAnchor="end">{ruler.millimetres} mm</text>
    </svg>
  );
}

export function Viewport({ frame, title, subtitle, view, onView, onPick, onInspect, stats, pressLabel, extraViews }: {
  frame: SceneFrame;
  title: string;
  subtitle: string;
  view: CameraView;
  onView: (value: CameraView) => void;
  onPick: (id: string, open: boolean) => void;
  onInspect: () => void;
  stats: { label: string; value: string; unit?: string }[];
  pressLabel?: string;
  extraViews?: { label:string; active:boolean; run:()=>void }[];
}) {
  const host = useRef<HTMLDivElement>(null);
  const viewer = useRef<ReturnType<typeof createViewer> | null>(null);
  const pick = useRef(onPick);
  const [ruler, setRuler] = useState<Ruler | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [reset, setReset] = useState(0);

  useEffect(() => { pick.current = onPick; }, [onPick]);
  useEffect(() => {
    if (!host.current) return;
    try {
      viewer.current = createViewer(host.current, (id, open) => pick.current(id, open), setRuler);
    } catch {
      setUnavailable(true);
    }
    return () => {
      viewer.current?.dispose();
      viewer.current = null;
    };
  }, []);

  useEffect(() => {
    const dimensions = frame.inspect
      ? String(frame.poses[0]?.cell.settings.width) + "x" + String(frame.poses[0]?.cell.settings.height)
      : String(frame.outline[0]?.[0]) + "/" + Math.max(...frame.outline.map(p => p[0])) +
        "x" + Math.max(...frame.outline.map(p => p[1]));
    viewer.current?.update(frame, view, [frame.inspect, frame.platen !== null, dimensions,
      frame.inspect && (frame.sheet || frame.solid) ? frame.selected : "",
      frame.solid?.presentation, frame.solid?.cut?.side, Boolean(frame.solid?.fixture), reset].join("/"));
  }, [frame, view, reset]);

  return (
    <section className={"model-panel"+(frame.solid?" solid-panel":"")} aria-label="仿真视窗">
      <div className="model-titlebar">
        <div className="model-title"><h2>{title}</h2><span>{subtitle}</span></div>
        <div className="view-buttons" role="group" aria-label="模型视角">
          {VIEWS.map(([key, label]) => <button className="button"
            aria-pressed={view === key && (!frame.solid || frame.solid.presentation==="assembly")} key={key}
            onClick={() => { onView(key); setReset(value => value + 1); }}>{label}</button>)}
          {extraViews?.map(({label,active,run})=><button className="button" aria-pressed={active} key={label}
            onClick={()=>{ run(); setReset(value=>value+1); }}>{label}</button>)}
        </div>
      </div>
      <div className="model-stage">
        <div className="canvas-host" ref={host}/>
        {unavailable ? <div className="viewport-unavailable">当前浏览器无法创建 WebGL 2 视窗。可用支持硬件加速的 Chrome 或 Edge 打开工作台。</div> : (
          <>
            {pressLabel && <div className="press-overlay">{pressLabel}</div>}
            <button className="button view-reset" aria-label="重置视角" title="重置视角"
              onClick={() => setReset(value => value + 1)}><RotateCcw size={19}/></button>
            {ruler && <RulerOverlay ruler={ruler}/>}
            <div className="viewport-hints">
              {frame.selected && !frame.inspect && (
                <button className="button selected-module" onClick={onInspect}><ScanSearch size={16}/>查看 {frame.selected}</button>
              )}
              <span>拖动旋转 · 滚轮缩放{frame.inspect && !frame.sheet && !frame.solid ? "" : " · 点击选中"}</span>
            </div>
          </>
        )}
      </div>
      <div className="readouts">
        {stats.map(({ label, value, unit }) => (
          <div key={label} className="readout">
            <span>{label}</span>
            <strong>{value}{unit && <small>{unit}</small>}</strong>
          </div>
        ))}
      </div>
    </section>
  );
}
