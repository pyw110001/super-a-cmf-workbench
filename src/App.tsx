import { useEffect, useRef, useState } from "react";
import { makePreset } from "./connectedDesign.ts";
import { buildSheet } from "./connected.ts";
import { readWorkbenchScheme, writeWorkbenchProject, type WorkbenchScheme } from "./connectedFiles.ts";
import { ConnectedWorkbench } from "./ConnectedWorkbench.tsx";
import type { SoleSettings } from "./design.ts";
import { download, type Scheme } from "./files.ts";
import { LegacyWorkbench } from "./LegacyWorkbench.tsx";
import { creaseDraft, newProject, solidDraft, type CreaseDraft, type SolidDraft } from "./project.ts";
import { buildSolid } from "./solid.ts";
import { solidPreset } from "./solidDesign.ts";
import { SolidWorkbench } from "./SolidWorkbench.tsx";
import type { Notice, WorkbenchBindings, WorkbenchStage } from "./WorkbenchShell.tsx";
import { CmfWorkbench } from "./cmf/CmfWorkbench.tsx";
import { verifyCmfAsset } from "./cmf/cmfAsset.ts";
import { isCmfProject, newCmfProject, readCmfProject, type CmfAsset, type CmfProject } from "./cmf/cmfProject.ts";
import { CMF_ASSEMBLIES, FOLD_ENTRIES } from "./cmf/cmfCatalog.ts";

export default function App() {
  const [project,setProject]=useState(newProject);
  const [cmf,setCmf]=useState(()=>newCmfProject(FOLD_ENTRIES[0].asset));
  const cmfDrafts = useRef(new Map<string, CmfProject>());
  const [cmfActive,setCmfActive]=useState(true);
  const [legacy,setLegacy]=useState<{id:number;scheme:Scheme}|null>(null);
  const [notice,setNotice]=useState<Notice|null>(null);
  useEffect(()=>{
    if (!notice || notice.error) return;
    const timer=window.setTimeout(()=>setNotice(null),3400);
    return ()=>window.clearTimeout(timer);
  },[notice]);

  useEffect(() => { cmfDrafts.current.set(cmf.asset.manifest.sha256, cmf); }, [cmf]);

  function chooseFold(asset: CmfAsset) {
    if (cmf.asset.manifest.sha256 === asset.manifest.sha256) return;
    cmfDrafts.current.set(cmf.asset.manifest.sha256, cmf);
    const draft = cmfDrafts.current.get(asset.manifest.sha256) ?? newCmfProject(asset);
    setCmf({ ...draft, view: cmf.view });
  }

  function editCrease(change: Partial<CreaseDraft>) {
    setProject(current=>({...current,crease:{...current.crease,...change}}));
  }

  function editSolid(change: Partial<SolidDraft>) {
    setProject(current=>({...current,solid:{...current.solid,...change}}));
  }

  function select(stage: WorkbenchStage) {
    setLegacy(null);
    setCmfActive(stage==="cmf");
    if (stage!=="cmf") {
      setProject(current=>current.activeStage===stage?current:{...current,activeStage:stage});
    }
  }

  async function openFile(source: string, name: string, current: ()=>boolean) {
    let value: unknown;
    try {
      value=JSON.parse(source);
    } catch {
      throw new Error("请打开有效的工作台方案 JSON。");
    }
    if (isCmfProject(value)) {
      const cmf=readCmfProject(value);
      await verifyCmfAsset(cmf.asset);
      if (!current()) return;
      setCmf(cmf);
      setLegacy(null);
      setCmfActive(true);
      setNotice({text:"已打开 "+name});
    } else if (current()) {
      open(readWorkbenchScheme(source),name);
      setCmfActive(false);
    }
  }

  function open(scheme: WorkbenchScheme,name: string) {
    if (scheme.version===1) {
      setLegacy(current=>({id:(current?.id??0)+1,scheme:scheme.data}));
    } else {
      if (scheme.version===2 || scheme.version===4) {
        const c=scheme.version===2?scheme.data:scheme.data.crease;
        buildSheet(c.design);
        if (c.baseline) buildSheet(c.baseline);
      }
      if (scheme.version===3 || scheme.version===4) {
        const s=scheme.version===3?scheme.data:scheme.data.solid;
        buildSolid(s.design);
        if (s.baseline) buildSolid(s.baseline);
      }
      if (scheme.version===4) setProject(scheme.data);
      if (scheme.version===2) setProject(current=>({...current,activeStage:"crease",crease:creaseDraft(scheme.data)}));
      if (scheme.version===3) setProject(current=>({...current,activeStage:"solid",solid:solidDraft(scheme.data)}));
      setLegacy(null);
    }
    setNotice({text:"已打开 "+name});
  }

  function sync() {
    const target=project.activeStage==="solid"?"折纸草图":"实体调校";
    try {
      if (project.activeStage==="solid") {
        const design={...project.crease.design,sole:{...project.solid.design.sole}};
        buildSheet(design);
        editCrease({design});
      } else {
        const design={...project.solid.design,sole:{...project.crease.design.sole}};
        buildSolid(design);
        editSolid({design});
      }
      setNotice({text:"鞋底长、宽和留边已同步至"+target+"。"});
    } catch(error) {
      setNotice({error:true,text:target+"同步失败。"+(error instanceof Error?error.message:"该鞋形无法装配。")});
    }
  }

  function legacyToSolid(sole: SoleSettings) {
    const stock=solidPreset("staggered",sole);
    let issue="";
    for (const perSide of [7,6,5]) {
      const design={...stock,perSide};
      try {
        buildSolid(design);
        const draft=solidDraft({design,baseline:null,displacement:0,load:"uniform",selected:null});
        setProject(current=>({...current,activeStage:"solid",solid:draft}));
        setLegacy(null);
        setNotice({text:"已沿用原鞋底长宽与留边，在实体调校生成每侧 "+perSide+" 块的样件。"});
        return;
      } catch(error) {
        if (error instanceof Error) issue=error.message;
      }
    }
    setNotice({error:true,text:"沿用当前鞋形时安装空间不足。"+issue});
  }

  const bindings:WorkbenchBindings={notice,setNotice,onLoad:openFile,
    stages:{active:cmfActive?"cmf":legacy?"legacy":project.activeStage,select,sync},
    onProjectSave:()=>{
      download("water-bomb-project-v4.json",writeWorkbenchProject(project),"application/json");
      setNotice({text:"已保存折纸草图与实体调校两个阶段。"});
    },
  };
  if (cmfActive) return <CmfWorkbench project={cmf} onProject={setCmf} bindings={bindings} assemblies={CMF_ASSEMBLIES}
    forms={FOLD_ENTRIES} onChooseForm={chooseFold}/>;
  if (legacy) return <LegacyWorkbench key={legacy.id} initial={legacy.scheme} bindings={bindings} onSolid={legacyToSolid}
    onUpgrade={sole=>{
      const design=makePreset("uniform",sole);
      setProject(current=>({...current,activeStage:"crease",crease:creaseDraft({design,baseline:null,displacement:0})}));
      setLegacy(null);
      setNotice({text:"已沿用原鞋底尺寸，打开折纸草图。"});
    }}/>;
  return project.activeStage==="crease"
    ? <ConnectedWorkbench draft={project.crease} onDraft={editCrease} bindings={bindings}/>
    : <SolidWorkbench draft={project.solid} onDraft={editSolid} bindings={bindings}/>;
}
