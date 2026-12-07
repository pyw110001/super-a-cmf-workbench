import { useMemo } from "react";
import { REGION_NAME, clamp } from "./design.ts";
import { branchHeight, COMPARISON_TRAVEL, PRESETS, connectedMaxAngle, makePreset, type ConnectedDesign, type PresetId } from "./connectedDesign.ts";
import { buildSheet, edgeOutlineStatus, firstOutlineCrossing, sheetAngles, sheetPose } from "./connected.ts";
import { connectedFold, connectedObj, connectedSvg } from "./connectedFiles.ts";
import type { CreaseDraft } from "./project.ts";
import { SheetCompareControls, SheetLayoutControls, SheetPressControls, SheetUnitControls, percent } from "./ConnectedControls.tsx";
import { millimetres } from "./Controls.tsx";
import { download } from "./files.ts";
import { Viewport } from "./Viewport.tsx";
import type { SceneFrame } from "./viewer.ts";
import { WorkbenchShell, type Mode, type WorkbenchBindings } from "./WorkbenchShell.tsx";

export function ConnectedWorkbench({ draft, bindings, onDraft }: {
  draft:CreaseDraft; bindings:WorkbenchBindings; onDraft:(patch:Partial<CreaseDraft>)=>void;
}) {
  const {design,baseline,mode,view,displacement:requested,region,selected,fraction}=draft;
  const sheet=useMemo(()=>buildSheet(design),[design]);
  const {setNotice}=bindings;
  const baselineSheet=useMemo(()=>mode==="compare" && baseline?buildSheet(baseline):null,[baseline,mode]);
  const plates=mode==="press"||mode==="compare";
  const maxTravel=Math.min(sheet.initialHeight,baselineSheet?.initialHeight ?? Infinity);
  const travel=plates?clamp(requested,0,maxTravel):0;
  const preview=mode==="unit"?sheet.initialHeight-branchHeight(sheet.lattice.b,sheet.initialParameter*fraction):travel;
  const pose=useMemo(()=>sheetPose(sheet,preview),[sheet,preview]);
  const crossing=useMemo(()=>firstOutlineCrossing(sheet),[sheet]);
  const boundary=useMemo(()=>sheet.edges.filter(e=>e.assignment==="B").map(e=>e.vertices),[sheet]);
  const outside=useMemo(()=>plates ? edgeOutlineStatus(sheet,pose.points):[],[sheet,plates,pose.points]);

  const index=(() => {
    const picked=sheet.cells.findIndex(cell=>cell.id===selected);
    if (picked>=0) return picked;
    const zoneCells=sheet.cells.filter(cell=>cell.region===region);
    const largest=Math.max(...zoneCells.map(cell=>cell.projectedArea));
    const targetX=design.sole.length*({ forefoot:.79,midfoot:.43,heel:.15 }[region]);
    const targetY=-.20*design.sole.width;
    let closest=Infinity, chosen=0;
    sheet.cells.forEach((cell,i)=>{
      if (cell.region!==region || cell.projectedArea<largest*.72) return;
      const distance=Math.hypot(cell.center[0]-targetX,cell.center[1]-targetY);
      if (distance<closest) { closest=distance;chosen=i; }
    });
    return chosen;
  })();
  const cell=sheet.cells[index];
  const inspect=mode==="unit";
  const renderData=useMemo(()=>({
    faces:sheet.faces.map(f=>f.vertices),
    faceCells:sheet.faces.map(f=>sheet.cells[f.cell].id),
    mountain:sheet.edges.filter(e=>e.assignment==="M").map(e=>e.vertices),
    valley:sheet.edges.filter(e=>e.assignment==="V").map(e=>e.vertices),
  }),[sheet]);
  const focusFaces=useMemo(()=>cell?[...cell.faces,...cell.neighbors.flatMap(i=>sheet.cells[i].faces)]:[],[cell,sheet.cells]);
  const sharedEdges=useMemo(()=>cell?sheet.edges.filter(edge=>edge.faces.length===2 &&
    edge.faces.some(i=>sheet.faces[i].cell===index) && edge.faces.some(i=>sheet.faces[i].cell!==index))
    .map(e=>e.vertices):[],[sheet.edges,sheet.faces,cell,index]);
  const angles=useMemo(()=>inspect?sheetAngles(sheet,pose.w):[],[sheet,pose.w,inspect]);

  const frame:SceneFrame={
    outline:sheet.outline,poses:[],inspect,platen:plates?pose.height:null,selected:cell?.id??null,
    highlighted:[],highlightKind:"contact",
    sheet:{
      points:pose.points,faces:renderData.faces,faceCells:renderData.faceCells,selectedFaces:cell?.faces??[],
      focus:inspect?focusFaces.flatMap(i=>sheet.faces[i].vertices.map(id=>pose.points[id])):[],
      boundary, mountain:inspect?renderData.mountain:[],valley:inspect?renderData.valley:[],
      shared:inspect?sharedEdges:[],outside,plate:sheet.plate,version:sheet,
    },
  };
  const comparison=useMemo(()=> mode==="compare" ? PRESETS.map(preset=>{
    const stock=buildSheet(makePreset(preset.id,design.sole));
    const measured=sheetPose(stock,COMPARISON_TRAVEL);
    return {id:preset.id,label:preset.name,counts:stock.counts,height:measured.height,
      expansion:measured.expansion,crossing:firstOutlineCrossing(stock)};
  }):[],[mode,design.sole]);
  const previous=baselineSheet?sheetPose(baselineSheet,travel):null;

  function changeMode(next: Mode) {
    if (mode===next) return;
    onDraft({mode:next,view:next==="press"?"side":"oblique",
      ...(next==="unit"?{fraction:1}:{}),...(next==="compare"?{displacement:COMPARISON_TRAVEL}:{})});
  }

  function update(next: ConnectedDesign,keepTravel=0) {
    const limit=connectedMaxAngle(next);
    const angle=Math.min(next.angle,limit);
    try {
      const design={...next,angle};
      buildSheet(design);
      onDraft({design,selected:null,displacement:keepTravel,fraction:1});
      if (angle!==next.angle) setNotice({text:"已按新参数把参考折角调至 "+angle+"°。"});
    } catch(error) {
      setNotice({error:true,text:error instanceof Error?error.message:"当前参数无法形成共边芯层。"});
    }
  }

  function applyPreset(preset: PresetId) {
    update(makePreset(preset,design.sole),mode==="compare"?COMPARISON_TRAVEL:0);
  }

  function pick(id: string,open=false) {
    const match=sheet.cells.find(cell=>cell.id===id);
    if (!match) return;
    onDraft({region:match.region,selected:id});
    if (open) changeMode("unit");
  }

  function file(format:"svg"|"fold"|"obj") {
    if (format==="svg") download("water-bomb-共边折痕.svg",connectedSvg(sheet),"image/svg+xml");
    else if (format==="fold") download("water-bomb-共边折痕.fold",connectedFold(sheet),"application/json");
    else download("water-bomb-共边鞋底.obj",connectedObj(sheet,pose.points,plates?travel:null),"text/plain");
    setNotice({text:"已导出 "+format.toUpperCase()+"，单位为毫米。"});
  }

  const stats = inspect?[
    {label:"单元",value:cell?.id??"—"},
    {label:"共边邻居",value:String(cell?.neighbors.length??0)},
    {label:"芯层高度",value:pose.height.toFixed(2),unit:"mm"},
  ]:[
    {label:"可见单元",value:String(sheet.cells.length)},
    {label:plates?"横向展开":"留边内覆盖",value:plates?"+"+Math.max(pose.expansion,0).toFixed(2):percent(sheet.coverage.total),unit:plates?"mm":undefined},
    {label:plates?"当前高度":"初始高度",value:pose.height.toFixed(2),unit:"mm"},
  ];

  return (
    <WorkbenchShell {...bindings} mode={mode} onMode={changeMode} edition="Water Bomb / 共边芯层"
      footer="共边刚性折面 · 底面可滑移"
      onSave={bindings.onProjectSave}
      exports={[
        {format:"svg",label:"整片展开 SVG",run:()=>file("svg")},
        {format:"fold",label:"整片折痕 FOLD",run:()=>file("fold")},
        {format:"obj",label:"当前整底 OBJ",run:()=>file("obj")},
      ]}
    >
      <Viewport frame={frame} title={inspect?"单元与共边":"整底模型"}
        subtitle={inspect?REGION_NAME[region]+" · "+(cell?.id??"—")
          :"概念右脚 · "+design.sole.length+" × "+design.sole.width+" mm"}
        view={view} onView={view=>onDraft({view})} onPick={pick} onInspect={()=>changeMode("unit")} stats={stats}
        pressLabel={plates?"压板下移 "+millimetres(travel):undefined}/>
      <aside className="inspector connected-inspector" aria-label="参数与结果">
        {mode==="layout" && <SheetLayoutControls design={design} sheet={sheet} region={region}
          onRegion={region=>onDraft({region,selected:null})} onPreset={applyPreset}
          onSole={patch=>{if(Object.entries(patch).some(([key,v])=>design.sole[key as keyof typeof design.sole]!==v)) update({...design,sole:{...design.sole,...patch}});}}
          onDesign={patch=>update({...design,...patch})}/>}
        {mode==="unit" && <SheetUnitControls sheet={sheet} index={index} angles={angles} fraction={fraction}
          onFraction={fraction=>onDraft({fraction})} onSelect={pick}/>}
        {mode==="press" && <SheetPressControls value={travel} max={sheet.initialHeight} height={pose.height}
          expansion={pose.expansion} crossing={crossing} outside={outside.length>0} onPress={displacement=>onDraft({displacement})}
          onLocate={()=>onDraft({displacement:crossing??0,view:"top"})}/>}
        {mode==="compare" && <SheetCompareControls value={travel} max={maxTravel} rows={comparison}
          height={pose.height} snapshot={previous?{height:previous.height,expansion:previous.expansion,currentExpansion:pose.expansion}:null}
          onPress={displacement=>onDraft({displacement})} onPreset={applyPreset} onBaseline={()=>{
            onDraft({baseline:design});setNotice({text:"已将当前方案存为基准。"});
          }}/>}
      </aside>
    </WorkbenchShell>
  );
}
