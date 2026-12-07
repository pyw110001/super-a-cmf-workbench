import { ArrowDown, ChevronDown, LocateFixed, RotateCcw } from "lucide-react";
import { AngleField, millimetres, NumericField, Slider, ZoneMap, ZoneTabs } from "./Controls.tsx";
import { REGION_NAME, SOLE_RANGES, type Region } from "./design.ts";
import type { Block, SolidModel } from "./solid.ts";
import { LOAD_CASES, MAX_TRAVEL, SIDE_NAME, SOLID_PRESETS, SOLID_RANGES, SOLID_ZONES, TEST_TRAVEL,
  type LoadCase, type SolidDesign, type SolidPreset } from "./solidDesign.ts";
import { CONTACT_LABEL, type SolidLimit, type SolidResult } from "./solidMotion.ts";

export function SolidLayoutControls({model,region,onRegion,onDesign,onPreset}: {
  model:SolidModel; region:Region; onRegion:(region:Region)=>void;
  onDesign:(design:SolidDesign)=>void; onPreset:(preset:SolidPreset)=>void;
}) {
  const { design,outline,counts }=model;
  const { sole,stack,perSide }=design;
  const zone=design.regions[region];
  const updateRegion=(patch:Partial<typeof zone>)=>onDesign({
    ...design,regions:{ ...design.regions,[region]:{ ...zone,...patch } },
  });
  const updateSole=(patch:Partial<typeof sole>)=>onDesign({ ...design,sole:{ ...sole,...patch } });

  return <>
    <h2>块状中底</h2>
    <div className="template-row solid-templates" role="group" aria-label="块状模板">
      {SOLID_PRESETS.map(({id,label,change})=><button key={id} className="template-button"
        aria-pressed={design.preset===id} onClick={()=>onPreset(id)}>
        <strong>{label}</strong><span>{change}</span>
      </button>)}
    </div>
    <details className="outline-controls solid-outline" open>
      <summary><strong>鞋形与堆叠</strong><span>概念右脚</span><ChevronDown size={17}/></summary>
      <div className="outline-fields">
        <NumericField label="鞋底长度" value={sole.length} range={SOLE_RANGES.length} unit="mm" onChange={length=>updateSole({length})}/>
        <NumericField label="鞋底宽度" value={sole.width} range={SOLE_RANGES.width} unit="mm" onChange={width=>updateSole({width})}/>
        <NumericField label="边缘留量" value={sole.margin} range={SOLE_RANGES.margin} unit="mm" step={.5} onChange={margin=>updateSole({margin})}/>
        <NumericField label="前掌堆叠" value={stack.forefoot} range={SOLID_RANGES.forefoot} unit="mm"
          onChange={forefoot=>onDesign({ ...design,stack:{ ...stack,forefoot } })}/>
        <NumericField label="后跟堆叠" value={stack.heel} range={SOLID_RANGES.heel} unit="mm"
          onChange={heel=>onDesign({ ...design,stack:{ ...stack,heel } })}/>
        <NumericField label="每侧块数" value={perSide} range={SOLID_RANGES.perSide} unit="块"
          onChange={value=>onDesign({ ...design,perSide:Math.round(value) })}/>
      </div>
    </details>
    <section className="inspector-section zone-section solid-zone">
      <div className="section-title"><h3>分区结构</h3><span className="fine">{REGION_NAME[region]} · <strong data-testid="solid-zone-count">{counts[region]}</strong> 块</span></div>
      <ZoneTabs region={region} onRegion={onRegion}/>
      <ZoneMap outline={outline} sole={sole} region={region} breaks={SOLID_ZONES}/>
      <div className="field-pair">
        <NumericField label="名义孔宽" value={zone.opening} range={SOLID_RANGES.opening} unit="mm" step={.25} onChange={opening=>updateRegion({opening})}/>
        <NumericField label="主肋厚度" value={zone.rib} range={SOLID_RANGES.rib} unit="mm" step={.1} onChange={rib=>updateRegion({rib})}/>
      </div>
      <AngleField label="初始肋角" value={zone.angle} range={SOLID_RANGES.angle} unit="°" step={.5} onChange={angle=>updateRegion({angle})}/>
      <AngleField label="分区方位角" value={zone.yaw??0} range={SOLID_RANGES.yaw} unit="°" step={1}
        onChange={yaw=>updateRegion({yaw:Math.round(yaw)})}/>
    </section>
  </>;
}

export function BlockDirectionControls({block,overridden,onChange,onReset}: {
  block:Block; overridden:boolean; onChange:(value:number)=>void; onReset:()=>void;
}) {
  return <section className="inspector-section block-direction">
    <div className="section-title"><h3>{block.id} · 单块朝向</h3>
      <span className="fine">{overridden?"单块覆盖":"随分区"}</span>
    </div>
    <AngleField label="单块方位角" value={block.mount.yaw} range={SOLID_RANGES.yaw} unit="°" step={1}
      onChange={value=>onChange(Math.round(value))}/>
    <div className="block-direction-status">
      <span className="fine">连接台内移 {block.mount.inset.toFixed(2)} mm</span>
      {overridden && <button className="button subtle" onClick={onReset}>恢复分区角度</button>}
    </div>
  </section>;
}

export function SolidUnitControls({blocks,block,size,initialGap,onSelect,onPress,onExport}: {
  blocks:Block[]; block:Block; size:[number,number,number]; initialGap:number;
  onSelect:(id:string)=>void; onPress:()=>void; onExport:()=>void;
}) {
  return <>
    <h2>单块试样</h2>
    <label className="cell-picker"><span>选择 Block</span>
      <select value={block.id} onChange={event=>onSelect(event.currentTarget.value)}>
        {blocks.map(item=><option key={item.id} value={item.id}>{item.id} · {REGION_NAME[item.region]}{SIDE_NAME[item.side]}</option>)}
      </select>
    </label>
    <section className="inspector-section">
      <div className="section-title"><h3>试样尺寸</h3><span className="technical">{block.id}</span></div>
      <div className="measure-list">
        <div><span>长 × 宽 × 高</span><strong>{size.map(d=>d.toFixed(1)).join(" × ")} mm</strong></div>
        <div><span>初始孔喉净距</span><strong>{millimetres(initialGap)}</strong></div>
        <div><span>主肋厚度</span><strong>{millimetres(block.settings.rib)}</strong></div>
        <div><span>初始肋角</span><strong>{block.settings.angle.toFixed(1)}°</strong></div>
      </div>
    </section>
    <section className="inspector-section">
      <h3>承托界面</h3>
      <p className="field-note">上下连接台分别贴合整底承托层。试样将两处压接面找平，保留原块的贯通窗口和斜肋。</p>
      <div className="travel-buttons">
        <button className="button" onClick={onExport}>导出 STL</button>
        <button className="button primary" onClick={onPress}><ArrowDown size={16}/>单块平压</button>
      </div>
    </section>
  </>;
}

export function LoadPicker({load,onLoad}: {load:LoadCase;onLoad:(load:LoadCase)=>void}) {
  return <label className="cell-picker solid-load"><span>加载工况</span>
    <select value={load} onChange={event=>onLoad(event.currentTarget.value as LoadCase)}>
      {LOAD_CASES.map(item=><option value={item.id} key={item.id}>{item.label}</option>)}
    </select>
  </label>;
}

export function SolidPressControls({result,limit,local,onPress,onLocate}: {
  result:SolidResult; limit:SolidLimit; local:boolean; onPress:(value:number)=>void; onLocate:()=>void;
}) {
  const contact=limit.contact;
  return <>
    <div className="travel solid-travel">
      <div className="section-title"><h3>实际下压</h3><output data-testid="solid-travel">{millimetres(result.travel)}</output></div>
      <Slider label="目标下压" valueText={millimetres(result.requested)} value={result.requested}
        range={[0,MAX_TRAVEL]} step={.05} onChange={onPress}/>
      <div className="travel-range"><span>0.00 mm</span><span>目标 {millimetres(result.requested)}</span><span>{MAX_TRAVEL.toFixed(2)} mm</span></div>
      <div className="travel-buttons">
        <button className="button" disabled={result.requested===0} onClick={()=>onPress(0)}><RotateCcw size={15}/>释放</button>
        <button className="button primary" onClick={()=>onPress(TEST_TRAVEL)}><ArrowDown size={15}/>下压 4 mm</button>
      </div>
    </div>
    <section className="inspector-section">
      <h3>孔壁与行程</h3>
      <div className="measure-list">
        <div><span>{local?"作用区最小孔喉净距":"最小孔喉净距"}</span><strong data-testid="solid-clearance">{millimetres(result.clearance.gap)}</strong></div>
        <div><span>所在块体</span><strong>{result.clearance.id}</strong></div>
        <div><span>几何限位</span><strong>{contact ? millimetres(limit.at) : "8 mm 内未触发"}</strong></div>
      </div>
    </section>
    {contact && <section className="inspector-section">
      <div className={result.atLimit?"contact-note":"model-note"} role="status">
        <strong>{CONTACT_LABEL[contact.kind]} · {contact.ids.join(" / ")}</strong>
        <span>首次检测于 {millimetres(limit.at)}。显示姿态保留接触前的最后安全位置。</span>
        <button className="button subtle" onClick={onLocate}><LocateFixed size={15}/>定位接触</button>
      </div>
    </section>}
  </>;
}

export interface SolidComparison {
  key:string;
  label:string;
  preset?:SolidPreset;
  result?:SolidResult;
  limit?:SolidLimit;
  error?:string;
}

export function SolidCompareControls({rows,saved,onPreset,onBaseline}: {
  rows:SolidComparison[]; saved:boolean; onPreset:(id:SolidPreset)=>void; onBaseline:()=>void;
}) {
  return <>
    <section className="inspector-section">
      <div className="section-title"><h3>同工况比较</h3><span className="fine">目标下压 4 mm</span></div>
      <table className="compare-table solid-comparison">
        <thead><tr><th scope="col">方案</th><th scope="col">实际下压<br/><small>mm</small></th>
          <th scope="col">最小孔隙<br/><small>mm</small></th><th scope="col">首接触</th></tr></thead>
        <tbody>{rows.map(row=><tr key={row.key}>
          <th scope="row">{row.preset
            ? <button className="table-link" onClick={()=>onPreset(row.preset!)} aria-label={"应用 "+row.label}>{row.label}</button>
            : row.label}</th>
          {row.error ? <td colSpan={3} className="attention">{row.error}</td> : <>
            <td>{row.result?.travel.toFixed(2)}</td>
            <td>{row.result?.clearance.gap.toFixed(2)}</td>
            <td>{row.limit?.contact?.ids.join(" / ") ?? "未触发"}</td>
          </>}
        </tr>)}</tbody>
      </table>
    </section>
    <section className="inspector-section">
      <button className="button full-width" onClick={onBaseline}>
        <RotateCcw size={15}/>{saved?"更新自存基准":"保存当前方案为基准"}
      </button>
    </section>
  </>;
}
