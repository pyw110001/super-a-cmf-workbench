import { ArrowDown, ArrowUp, ChevronDown, LocateFixed, RotateCcw } from "lucide-react";
import { REGIONS, REGION_NAME, SOLE_RANGES, type Region, type SoleSettings } from "./design.ts";
import { COMPARISON_TRAVEL, CONNECTED_RANGES, PRESETS, connectedMaxAngle, type ConnectedDesign, type PresetId } from "./connectedDesign.ts";
import type { Sheet, SheetCell } from "./connected.ts";
import { AngleField, NumericField, Slider, ZoneMap, ZoneTabs, millimetres } from "./Controls.tsx";
import { bounds2, planar } from "./trim.ts";

export const percent = (n: number) => (n*100).toFixed(1)+"%";
const mm = (n: number) => n.toFixed(2);

export function TemplateRow({active,onPreset}: {active:PresetId;onPreset:(preset:PresetId)=>void}) {
  return <div className="template-row" role="group" aria-label="预设模板">
    {PRESETS.map(preset=><button key={preset.id} className="template-button"
      aria-pressed={preset.id===active} onClick={()=>onPreset(preset.id)}>
      <strong>{preset.name}</strong><small>{preset.hint}</small>
    </button>)}
  </div>;
}

export function SheetLayoutControls({design,sheet,region,onRegion,onPreset,onSole,onDesign}: {
  design:ConnectedDesign; sheet:Sheet; region:Region; onRegion:(region:Region)=>void;
  onPreset:(id:PresetId)=>void; onSole:(patch:Partial<SoleSettings>)=>void; onDesign:(patch:Partial<ConnectedDesign>)=>void;
}) {
  const {sole}=design;
  const safeAngle=connectedMaxAngle(design);
  return <>
    <h2>排布参数</h2>
    <TemplateRow active={design.preset} onPreset={onPreset}/>
    <details className="outline-controls v2-outline">
      <summary><strong>鞋底轮廓</strong><span>{sole.length} × {sole.width} mm · 留边 {sole.margin} mm</span><ChevronDown size={16}/></summary>
      <div className="outline-fields">
        <NumericField label="鞋底长度" unit="mm" value={sole.length} range={SOLE_RANGES.length} onChange={length=>onSole({length})}/>
        <NumericField label="鞋底宽度" unit="mm" value={sole.width} range={SOLE_RANGES.width} onChange={width=>onSole({width})}/>
        <NumericField label="边缘留量" unit="mm" value={sole.margin} range={SOLE_RANGES.margin} step={.5} onChange={margin=>onSole({margin})}/>
      </div>
    </details>
    <section className="inspector-section zone-section v2-zone">
      <div className="section-title"><h3>分区密度</h3><span className="fine">{REGION_NAME[region]}覆盖 {percent(sheet.coverage[region])}</span></div>
      <ZoneTabs region={region} onRegion={onRegion}/>
      <ZoneMap outline={sheet.outline} sole={sole} region={region}/>
      <div className="density-row">
        <AngleField key={region} label="节距缩减" unit="%" value={design.density[region]} range={CONNECTED_RANGES.density}
          onChange={value=>onDesign({ density:{...design.density,[region]:value} })}/>
      </div>
      <div className="density-facts"><span>{REGION_NAME[region]} <strong data-testid="region-count">{sheet.counts[region]}</strong> 个单元</span>
        <span>{(sheet.counts[region]*10000/sheet.zoneArea[region]).toFixed(1)} 个/100 cm²</span></div>
    </section>
    <section className="inspector-section">
      <div className="field-pair">
        <NumericField label="名义展开长度" unit="mm" value={design.unitLength}
          range={CONNECTED_RANGES.unitLength} step={.5} onChange={unitLength=>onDesign({unitLength})}/>
        <NumericField label="名义展开宽度" unit="mm" value={design.unitWidth}
          range={CONNECTED_RANGES.unitWidth} step={.5} onChange={unitWidth=>onDesign({unitWidth})}/>
      </div>
    </section>
    <section className="inspector-section angles">
      <AngleField label="参考折角" unit="°" value={design.angle} range={[0,safeAngle]} step={.1}
        onChange={angle=>onDesign({angle})}/>
      <AngleField label="整体方向" unit="°" value={design.rotation} range={CONNECTED_RANGES.rotation}
        onChange={rotation=>onDesign({rotation})}/>
      <p className="field-note">当前构型的参考折角上限为 {safeAngle.toFixed(1)}°。</p>
    </section>
  </>;
}

function CellDiagram({sheet,index}: {sheet:Sheet;index:number}) {
  const cell=sheet.cells[index];
  const indices=new Set(cell.faces.flatMap(face=>[...sheet.faces[face].vertices]));
  const toSvg = (point: (typeof sheet.flat)[number]) => {
    const [x,y]=planar(point);
    return [x,-y] as const;
  };
  const points=sheet.flat.map(toSvg);
  const {minX,maxX,minY,maxY}=bounds2([...indices].map(i=>points[i]));
  return <svg className="pattern-diagram sheet-pattern" viewBox={[minX-4,minY-4,maxX-minX+8,maxY-minY+8].join(" ")}
    role="img" aria-label={"单元 "+cell.id+" 的展开折痕和共享边"}>
    <g className="pattern-facets">
      {cell.faces.map(index=><polygon key={index} points={sheet.faces[index].vertices.map(i=>points[i].join(",")).join(" ")}/>)}
    </g>
    {sheet.edges.map(({assignment,faces,vertices:[a,b]},i)=>{
      if (!faces.some(face=>sheet.faces[face].cell===index) || assignment==="F") return null;
      const [x,y]=points[a], [p,q]=points[b];
      const color = assignment==="M" ? "pattern-mountain" : assignment==="V" ? "pattern-valley" : "pattern-outline";
      return <line key={i} className={color} x1={x} y1={y} x2={p} y2={q}/>;
    })}
  </svg>;
}

function angleBand(values: number[]) {
  if (!values.length) return "—";
  const min=Math.min(...values).toFixed(1), max=Math.max(...values).toFixed(1);
  return (min===max?min:min+"–"+max)+"°";
}

export function SheetUnitControls({sheet,index,angles,fraction,onFraction,onSelect}: {
  sheet:Sheet; index:number; angles:number[]; fraction:number; onFraction:(fraction:number)=>void;
  onSelect:(id:string)=>void;
}) {
  const cell:SheetCell=sheet.cells[index];
  const mountains=cell.creases.filter(i=>sheet.edges[i].assignment==="M").map(i=>Math.abs(angles[i]));
  const valleys=cell.creases.filter(i=>sheet.edges[i].assignment==="V").map(i=>Math.abs(angles[i]));
  return <>
    <h2>共边单元</h2>
    <label className="cell-picker"><span>选择单元</span>
      <select aria-label="选择单元" value={cell.id} onChange={event=>onSelect(event.currentTarget.value)}>
        {sheet.cells.map(item=><option key={item.id} value={item.id}>{REGION_NAME[item.region]} · {item.id}</option>)}
      </select>
    </label>
    <section className="inspector-section pattern-section">
      <div className="section-title"><h3>二维折痕</h3><span className="technical">{cell.id}</span></div>
      <CellDiagram sheet={sheet} index={index}/>
      <div className="legend"><span><i className="legend-mountain"/>山折</span><span><i className="legend-valley"/>谷折</span><span><i/>裁边</span></div>
    </section>
    <section className="inspector-section">
      <div className="detail-pair"><span>实际山折角<strong>{angleBand(mountains)}</strong></span>
        <span>实际谷折角<strong>{angleBand(valleys)}</strong></span></div>
      <div className="shared-list"><h3>共边邻居</h3>
        <div>{cell.neighbors.map(id=><button key={id} className="button" onClick={()=>onSelect(sheet.cells[id].id)}>
          {sheet.cells[id].id}
        </button>)}</div>
      </div>
    </section>
    <section className="inspector-section preview-fold">
      <div className="section-title"><h3>整片折展</h3><output>{Math.round(fraction*100)}%</output></div>
      <Slider label="整片折展" value={100*fraction} range={[0,100]} onChange={value=>onFraction(value/100)} disabled={!sheet.initialParameter}/>
      <div className="slider-endpoints">
        <button className="button subtle" onClick={()=>onFraction(0)}><ArrowUp size={15}/>展开</button>
        <button className="button subtle" onClick={()=>onFraction(1)}><ArrowDown size={15}/>初始姿态</button>
      </div>
    </section>
  </>;
}

export function SheetTravel({value,max,onPress}: {value:number;max:number;onPress:(value:number)=>void}) {
  return <div className="travel">
    <div className="section-title"><h3>压板位移</h3><output data-testid="compression">{millimetres(value)}</output></div>
    <Slider label="压板位移" valueText={millimetres(value)} value={max>0 ? value/max*1000 : 0}
      range={[0,1000]} step={1} disabled={max<=0} onChange={fraction=>onPress(fraction/1000*max)}/>
    <div className="travel-range"><span>0.00 mm</span><span>{millimetres(max)}</span></div>
    <div className="travel-buttons">
      <button className="button" onClick={()=>onPress(0)} disabled={value===0}><RotateCcw size={15}/>释放</button>
      <button className="button primary" onClick={()=>onPress(COMPARISON_TRAVEL)} disabled={max<COMPARISON_TRAVEL}><ArrowDown size={15}/>下压 4 mm</button>
    </div>
  </div>;
}

export function SheetPressControls({value,max,height,expansion,crossing,outside,onPress,onLocate}: {
  value:number; max:number; height:number; expansion:number; crossing:number|null; outside:boolean;
  onPress:(value:number)=>void; onLocate:()=>void;
}) {
  return <>
    <h2>压缩模拟</h2>
    <SheetTravel value={value} max={max} onPress={onPress}/>
    <section className="inspector-section">
      <h3>当前几何</h3>
      <div className="measure-list">
        <div><span>芯层高度</span><strong>{millimetres(height)}</strong></div>
        <div><span>横向展开量</span><strong>+{millimetres(Math.max(0,expansion))}</strong></div>
        <div><span>首次越过外底</span><strong data-testid="crossing">{crossing===null?"行程内未越界":millimetres(crossing)}</strong></div>
      </div>
    </section>
    <section className="inspector-section">
      <div className={outside?"contact-note":"model-note"} role="status">
        <strong>{outside?"芯层已越过外底":"芯层可在底面滑移"}</strong>
        <span>{outside?"视窗内的红线标记越过外底的芯层边界。":"横向展开使芯层靠近外底边界，可在俯视下查看首次越界位置。"}</span>
        {crossing!==null && <button className="button subtle" onClick={onLocate}><LocateFixed size={15}/>查看首次越界</button>}
      </div>
    </section>
  </>;
}

export interface ComparisonRow {
  id:PresetId;
  label:string;
  counts:Sheet["counts"];
  height:number;
  expansion:number;
  crossing:number|null;
}

export function SheetCompareControls({rows,value,max,height,snapshot,onPress,onPreset,onBaseline}: {
  rows:ComparisonRow[]; value:number; max:number; height:number;
  snapshot:{height:number;expansion:number;currentExpansion:number}|null;
  onPress:(value:number)=>void; onPreset:(id:PresetId)=>void; onBaseline:()=>void;
}) {
  return <>
    <h2>方案对比</h2>
    <SheetTravel value={value} max={max} onPress={onPress}/>
    <section className="inspector-section">
      <div className="section-title"><h3>标准模板</h3><span className="fine">共用当前鞋形 · 下压 4 mm</span></div>
      <table className="compare-table v2-comparison">
        <thead><tr><th scope="col">模板<br/><small>前 / 中 / 后掌单元</small></th><th scope="col">高度<br/><small>mm</small></th><th scope="col">横向展开<br/><small>mm</small></th><th scope="col">首越界<br/><small>mm</small></th></tr></thead>
        <tbody>{rows.map(row=><tr key={row.id}>
          <th scope="row"><button onClick={()=>onPreset(row.id)} className="table-link" aria-label={"应用 "+row.label}>{row.label}</button>
            <small>{REGIONS.map(zone=>row.counts[zone]).join(" / ")}</small></th>
          <td>{mm(row.height)}</td><td>+{mm(row.expansion)}</td><td>{row.crossing===null?"—":mm(row.crossing)}</td>
        </tr>)}</tbody>
      </table>
    </section>
    <section className="inspector-section">
      <h3>自存基准</h3>
      {snapshot && <table className="compare-table">
        <thead><tr><th scope="col">相同位移 {mm(value)} mm</th><th scope="col">基准</th><th scope="col">当前</th></tr></thead>
        <tbody>
          <tr><th scope="row">高度</th><td>{mm(snapshot.height)} mm</td><td>{mm(height)} mm</td></tr>
          <tr><th scope="row">横向展开量</th><td>+{mm(snapshot.expansion)} mm</td><td>+{mm(snapshot.currentExpansion)} mm</td></tr>
        </tbody>
      </table>}
      <button className="button full-width" onClick={onBaseline}><RotateCcw size={16}/>{snapshot?"用当前方案更新基准":"保存当前方案为基准"}</button>
    </section>
  </>;
}
