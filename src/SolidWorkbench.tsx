import { useMemo, useState } from "react";
import { REGION_NAME, type Point2, type Point3, type Region } from "./design.ts";
import { download } from "./files.ts";
import { buildSolid, defaultBlock, heightOnCarrier, imposedOffset, makeSolidLoad, sampleSolid,
  solidAssembly, type Block, type SolidLoad, type SolidModel } from "./solid.ts";
import { CARRIER, LOAD_CASES, LOAD_RADIUS, MAX_TRAVEL, SIDE_NAME, SOLID_PRESETS, TEST_TRAVEL, solidPreset, type LoadCase,
  type SolidDesign, type SolidPreset } from "./solidDesign.ts";
import { blockStl, solidObj } from "./solidFiles.ts";
import type { SolidDraft } from "./project.ts";
import { analyzeSolid, CONTACT_LABEL, solidResult, type SolidLimit } from "./solidMotion.ts";
import { meshBounds, type SolidPart } from "./solidMesh.ts";
import { BlockDirectionControls, LoadPicker, SolidCompareControls, type SolidComparison, SolidLayoutControls, SolidPressControls,
  SolidUnitControls } from "./SolidControls.tsx";
import { Viewport } from "./Viewport.tsx";
import type { RenderSolid, SceneFrame } from "./viewer.ts";
import { WorkbenchShell, type Mode, type WorkbenchBindings } from "./WorkbenchShell.tsx";

const REST_LIMIT: SolidLimit = { safe:0, at:0, contact:null };

function applyStock(preset: SolidPreset, design: SolidDesign) {
  return { ...solidPreset(preset,design.sole), stack:{ ...design.stack } };
}

function chooseBlock(model: SolidModel, preferred: string|null) {
  return model.blocks.find(block=>block.id===preferred) ?? defaultBlock(model);
}

function assess(design: SolidDesign, loadKind: LoadCase, preferred: string, station:Point2,
  row:Pick<SolidComparison,"key"|"label"|"preset">):SolidComparison {
  try {
    const model=buildSolid(design);
    const matched=model.blocks.find(block=>block.id===preferred);
    if (loadKind==="sample" && !matched) throw new Error("此方案没有 "+preferred+" 试样。");
    const load=makeSolidLoad(model,loadKind,matched??defaultBlock(model),station);
    const limit=analyzeSolid(model,load,TEST_TRAVEL);
    return { ...row, limit,result:solidResult(model,load,limit,TEST_TRAVEL) };
  } catch(error) {
    return { ...row,error:error instanceof Error ? error.message : "当前鞋形无法装配此模板。" };
  }
}

function loadTrace(model: SolidModel, load: SolidLoad, travel: number): Point3[] {
  if (load.kind==="sample" || load.kind==="uniform") return [];
  return Array.from({ length:72 },(_,i):Point3=>{
    const angle=i/72*Math.PI*2;
    const x=load.center[0]+Math.cos(angle)*LOAD_RADIUS;
    const y=load.center[1]+Math.sin(angle)*LOAD_RADIUS;
    const row=model.yBounds(x);
    const onSole=y>=row.ys[0] && y<=row.ys[8];
    const z=onSole ? heightOnCarrier(model,load,travel,x,y)
      : model.upper(x)+CARRIER-imposedOffset(load,travel,x,y);
    return [x,y,z+.32];
  });
}

function cutAt(parts: SolidPart[], block: Block) {
  let y=block.center[1]+.0023;
  while (parts.some(part=>part.points.some(point=>Math.abs(point[1]-y)<1e-5))) y+=.0031;
  return { y,side:block.side };
}

export function SolidWorkbench({draft,bindings,onDraft}: {
  draft:SolidDraft;bindings:WorkbenchBindings;onDraft:(patch:Partial<SolidDraft>)=>void;
}) {
  const {design,baseline,mode,view,presentation,displacement:requested,load:loadKind,region,selected}=draft;
  const model=useMemo(()=>buildSolid(design),[design]);
  const [issue,setIssue]=useState<{design:SolidDesign;text:string}|null>(null);
  const warning=issue?.design===design?issue.text:null;
  const {setNotice}=bindings;
  const block=chooseBlock(model,selected);

  const testVisible=mode==="press" || mode==="compare";
  const activeKind=mode==="unit"?"sample":testVisible?loadKind:"uniform";
  const local=activeKind==="heel" || activeKind==="forefoot";
  const load=useMemo(()=>makeSolidLoad(model,activeKind,block),[model,activeKind,block]);
  const limit=useMemo(()=>testVisible?analyzeSolid(model,load,mode==="compare"?TEST_TRAVEL:MAX_TRAVEL):REST_LIMIT,
    [model,load,mode,testVisible]);
  const target=mode==="compare"?TEST_TRAVEL:mode==="press"?requested:0;
  const result=useMemo(()=>solidResult(model,load,limit,target),[model,load,limit,target]);
  const parts=useMemo(()=>solidAssembly(model,load,result.travel),[model,load,result.travel]);
  const sample=mode==="unit" || activeKind==="sample";
  const trace=useMemo(()=>testVisible && presentation==="assembly"?loadTrace(model,load,result.travel):[],
    [model,load,result.travel,testVisible,presentation]);
  const section=useMemo(()=>presentation==="section"?cutAt(parts,block):undefined,[parts,block,presentation]);
  const contact=result.atLimit?limit.contact:null;
  const readings=useMemo(()=>{
    if (mode!=="unit") return null;
    const b=meshBounds(parts[0].points);
    return {size:b.max.map((value,i)=>value-b.min[i]) as [number,number,number],gap:result.clearance.gap};
  },[mode,parts,result.clearance.gap]);
  const comparable=useMemo(()=>{
    if (mode!=="compare") return [];
    const stock=SOLID_PRESETS.map(({id,label})=>assess(applyStock(id,design),loadKind,block.id,load.center,{key:id,label,preset:id}));
    if (baseline) stock.push(assess(baseline,loadKind,block.id,load.center,{key:"baseline",label:"自存基准"}));
    stock.push({key:"current",label:"当前方案",result,limit});
    return stock;
  },[mode,design,loadKind,block.id,load.center,baseline,result,limit]);

  const outer=block.side==="lateral"?-1:1;
  const toward=block.mount.xy(block.anchor[0],block.anchor[1]+outer*15);
  const bound=sample?meshBounds(parts[0].points):null;
  const markHeight=bound?bound.max[2]+3:model.upper(block.center[0])+CARRIER+3;
  const rendered:RenderSolid={
    parts,presentation,cut:section,trace,point:contact?.point??null,
    direction:view==="top" && presentation==="assembly"
      ? {from:[...block.center,markHeight],to:[...toward,markHeight]} : undefined,
    fixture:bound && testVisible && presentation==="assembly"
      ? {center:[(bound.min[0]+bound.max[0])/2,(bound.min[1]+bound.max[1])/2],
        length:bound.max[0]-bound.min[0]+8,width:bound.max[1]-bound.min[1]+8,
        bottom:block.flatBottom,top:block.flatTop-result.travel}
      :undefined,
  };
  const frame:SceneFrame={
    solid:rendered, outline:model.outline,poses:[],inspect:sample,platen:null,
    selected:block.id,highlighted:contact?.ids??warning?.match(/\b[LM]-[HMF]\d+\b/g)??[],highlightKind:"contact",
  };

  function changeMode(next: Mode) {
    if (next===mode) return;
    onDraft({mode:next,presentation:"assembly",view:next==="press"?"side":"oblique"});
  }

  function changeLoad(kind: LoadCase) {
    onDraft({load:kind,presentation:"assembly",...(kind==="sample"?{view:"oblique"}:{})});
  }

  function update(next: SolidDesign) {
    const layoutChanged=next.perSide!==design.perSide;
    const candidate=layoutChanged?{...next,blockYaw:{}}:next;
    if (JSON.stringify(design)===JSON.stringify(candidate)) {
      setIssue(null);
      return;
    }
    try {
      buildSolid(candidate);
      onDraft({design:candidate,...(layoutChanged?{selected:null}:{})});
      setIssue(null);
      if (layoutChanged && Object.keys(design.blockYaw??{}).length) {
        setNotice({text:"块数已更新，单块朝向恢复随分区。"});
      }
    } catch(error) {
      setIssue({design,text:error instanceof Error?error.message:"当前参数无法完成块体装配。"});
    }
  }

  function changeBlockYaw(value?:number) {
    const blockYaw={...design.blockYaw};
    if (value===undefined) delete blockYaw[block.id];
    else blockYaw[block.id]=value;
    update({...design,blockYaw});
  }

  function selectRegion(region:Region) {
    const next=model.blocks.find(item=>item.region===region && item.side===block.side)
      ?? model.blocks.find(item=>item.region===region);
    onDraft({region,selected:next?.id??null});
  }

  function pick(id: string,open=false) {
    const chosen=model.blocks.find(item=>item.id===id);
    if (!chosen) return;
    onDraft({selected:chosen.id,region:chosen.region});
    if (open) changeMode("unit");
  }

  function locateContact() {
    if (!limit.contact) return;
    pick(limit.contact.ids[0]);
    onDraft({displacement:Math.max(requested,Math.min(MAX_TRAVEL,Math.ceil(limit.at/.05)*.05)),
      presentation:"section",view:"side"});
  }

  function exportStl() {
    try {
      download("water-bomb-"+block.id+"-试样-mm.stl",blockStl(sampleSolid(model,block)),"model/stl");
      setNotice({ text:"已导出 "+block.id+" 单块 STL，切片时使用毫米。" });
    } catch(error) {
      setNotice({error:true,text:error instanceof Error?error.message:"无法导出单块试样。"});
    }
  }

  function exportAssembly() {
    const whole=sample?solidAssembly(model,makeSolidLoad(model,"uniform",block),0):parts;
    download("water-bomb-v4-整底-mm.obj",solidObj(whole,sample?0:result.travel),"text/plain");
    setNotice({text:sample?"已导出整底装配 OBJ（单块工况下采用整底初始姿态）。":"已按当前姿态导出分部件整底 OBJ。"});
  }

  const stats=sample ? [
    {label:"当前试样",value:block.id},
    {label:"当前孔喉净距",value:result.clearance.gap.toFixed(2),unit:"mm"},
    {label:"主肋厚度",value:block.settings.rib.toFixed(1),unit:"mm"},
  ] : [
    {label:"装配块体",value:String(model.blocks.length),unit:"块"},
    testVisible ? {label:"实际下压",value:result.travel.toFixed(2),unit:"mm"}
      : {label:"后跟 / 前掌堆叠",value:design.stack.heel+" / "+design.stack.forefoot,unit:"mm"},
    {label:local?"作用区最小孔隙":"最小孔喉净距",value:result.clearance.gap.toFixed(2),unit:"mm"},
  ];
  const pressLabel=contact?CONTACT_LABEL[contact.kind]+" · "+contact.ids.join(" / ")
    : section?"剖切 "+block.id+" · "+SIDE_NAME[block.side]
      : presentation==="exploded"?"上承托层 / Block / 下承托层 / 橡胶外底"
        : testVisible?LOAD_CASES.find(item=>item.id===activeKind)?.label
          : view==="top"?block.id+" · 孔口朝向 "+(block.mount.yaw>0?"+":"")+block.mount.yaw+"°":undefined;
  const rotation=<BlockDirectionControls block={block} overridden={design.blockYaw?.[block.id]!==undefined}
    onChange={changeBlockYaw} onReset={()=>changeBlockYaw()}/>;

  return <WorkbenchShell {...bindings} mode={mode} onMode={changeMode} edition="Water Bomb · 块状中底"
    footer="v4 · 几何位移与接触 · 概念制样"
    onSave={bindings.onProjectSave}
    exports={[
      {format:"obj",label:"分部件整底 OBJ",run:exportAssembly},
      {format:"stl",label:"选中 Block 试样 STL",run:exportStl},
    ]}>
    <Viewport frame={frame} title={sample?"Block 试样":"块状鞋底"}
      subtitle={sample?REGION_NAME[block.region]+SIDE_NAME[block.side]+" · "+block.id:
        "概念右脚 · "+design.sole.length+" × "+design.sole.width+" mm"}
      view={view} onView={view=>onDraft({view,presentation:"assembly"})} onPick={pick} onInspect={()=>changeMode("unit")}
      stats={stats} pressLabel={pressLabel} extraViews={[
        {label:"剖切",active:presentation==="section",run:()=>{
          onDraft({presentation:presentation==="section"?"assembly":"section",view:"side"});
        }},
        ...(!sample?[{label:"分层",active:presentation==="exploded",run:()=>{
          onDraft({presentation:presentation==="exploded"?"assembly":"exploded",view:"oblique"});
        }}]:[]),
      ]}/>
    <aside className="inspector solid-inspector" aria-label="参数与结果">
      {warning && <p role="alert" className="solid-warning">{warning}</p>}
      {mode==="layout" && <>
        <SolidLayoutControls model={model} region={region} onRegion={selectRegion} onDesign={update}
          onPreset={preset=>update(applyStock(preset,design))}/>
        <label className="cell-picker solid-block-select"><span>选中 Block</span>
          <select value={block.id} onChange={event=>pick(event.currentTarget.value)}>
            {model.blocks.map(item=><option key={item.id} value={item.id}>{item.id} · {REGION_NAME[item.region]}{SIDE_NAME[item.side]}</option>)}
          </select>
        </label>
        {rotation}
      </>}
      {mode==="unit" && readings && <>
        <SolidUnitControls blocks={model.blocks} block={block} size={readings.size}
          initialGap={readings.gap} onSelect={pick} onExport={exportStl}
          onPress={()=>onDraft({displacement:0,load:"sample",mode:"press",view:"oblique",presentation:"assembly"})}/>
        {rotation}
      </>}
      {testVisible && <>
        <h2>{mode==="compare"?"方案对比":"压缩试验"}</h2>
        <LoadPicker load={loadKind} onLoad={changeLoad}/>
        {loadKind==="sample" && <label className="cell-picker solid-load"><span>试样</span>
          <select value={block.id} onChange={event=>pick(event.currentTarget.value)}>
            {model.blocks.map(item=><option key={item.id} value={item.id}>{item.id} · {REGION_NAME[item.region]}{SIDE_NAME[item.side]}</option>)}
          </select>
        </label>}
        {mode==="press" && <SolidPressControls result={result} limit={limit} local={local}
          onPress={displacement=>onDraft({displacement})} onLocate={locateContact}/>}
        {mode==="compare" && <SolidCompareControls rows={comparable} saved={baseline!==null}
          onPreset={preset=>update(applyStock(preset,design))} onBaseline={()=>{
            onDraft({baseline:design}); setNotice({text:"已保存当前块状方案为对比基准。"});
          }}/>}

      </>}
    </aside>
  </WorkbenchShell>;
}
