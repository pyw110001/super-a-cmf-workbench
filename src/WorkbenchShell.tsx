import { useEffect, useRef, type ChangeEvent, type ReactNode } from "react";
import { ArrowRight, BookOpen, Download, FileBox, FileImage, FileJson, FileSpreadsheet, FileUp, FolderOpen, Save, ScanLine, X } from "lucide-react";
import ReactMarkdown from "react-markdown";
import research from "../docs/waterbomb-research.md?raw";
import { MAX_PROJECT_BYTES } from "./cmf/cmfProject.ts";
import { DESIGN_STAGES, WORKBENCH_MODES, type DesignStage, type Mode } from "./project.ts";
export type { Mode } from "./project.ts";

export type WorkbenchStage = DesignStage | "journey" | "cmf";
export interface Notice { text:string; error?:boolean }

export interface WorkbenchBindings {
  notice: Notice | null;
  setNotice: (notice: Notice | null) => void;
  onLoad: (source: string, name: string, current: ()=>boolean) => Promise<void>;
  stages: {active:WorkbenchStage | "legacy"; select:(stage:WorkbenchStage)=>void; sync:()=>void};
  onProjectSave:()=>void;
}

interface ExportAction {
  format: "svg"|"fold"|"obj"|"stl"|"png"|"csv";
  label: string;
  run: () => void;
  disabled?: boolean;
}

const EXPORT_ICON={svg:ScanLine,fold:FileJson,obj:FileBox,stl:FileBox,png:FileImage,csv:FileSpreadsheet};
const STAGES=[{id:"journey",label:"设计演进"}, ...DESIGN_STAGES,{id:"cmf",label:"CMF 评审"}] as const;

function FoldMark() {
  return (
    <div className="fold-mark" aria-hidden="true">
      <svg viewBox="0 0 44 44">
        <path d="M5 31 13 14 22 21 39 8 30 35 21 25 5 31Z M5 31 22 21 30 35 M13 14 21 25 M22 21 39 8"
          fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/>
      </svg>
    </div>
  );
}

export function WorkbenchShell({ mode,onMode,edition,footer,exports,onSave,notice,setNotice,onLoad,stages,children }: WorkbenchBindings & {
  mode: Mode | null;
  onMode?: (mode:Mode)=>void;
  edition: string;
  footer: string;
  exports: ExportAction[];
  onSave?: ()=>void;
  children:ReactNode;
}) {
  const fileInput=useRef<HTMLInputElement>(null);
  const exportMenu=useRef<HTMLDetailsElement>(null);
  const dialog=useRef<HTMLDialogElement>(null);
  const readRequest=useRef(0);

  useEffect(()=>{
    const outside=(event: PointerEvent)=>{
      const details=exportMenu.current;
      if(details?.open && event.target instanceof Node && !details.contains(event.target)) details.open=false;
    };
    document.addEventListener("pointerdown",outside);
    return ()=>{
      document.removeEventListener("pointerdown",outside);
      readRequest.current++;
    };
  },[]);

  async function fileSelected(event:ChangeEvent<HTMLInputElement>) {
    const file=event.currentTarget.files?.[0];
    event.currentTarget.value="";
    if (!file) return;
    const request=++readRequest.current;
    try {
      if (file.size>MAX_PROJECT_BYTES) throw new Error("方案文件过大，请选择工作台存档 JSON。");
      const source=await file.text();
      if (request===readRequest.current) await onLoad(source,file.name,()=>request===readRequest.current);
    } catch(error) {
      if (request===readRequest.current) {
        setNotice({ error:true,text:error instanceof Error ? error.message : "无法打开这个方案。" });
      }
    }
  }

  return (
    <div className="app-shell">
      <header className={"app-header"+(mode===null?" cmf-header":"")}>
        <div className="brand"><FoldMark/><div><h1>{mode===null?"折纸鞋底工作台":"折纸鞋底仿真"}</h1><span>{edition}</span></div></div>
        {mode!==null && <nav className="navigation" aria-label="工作台模式">
          {WORKBENCH_MODES.map(([key,label])=><button key={key} aria-pressed={mode===key} onClick={()=>onMode?.(key)}>{label}</button>)}
        </nav>}
        <div className="file-actions">
          <input ref={fileInput} className="visually-hidden" type="file" accept=".json,application/json"
            aria-label="选择方案 JSON" tabIndex={-1} onChange={fileSelected}/>
          <button className="button file-button research-button" title="研究资料" aria-label="研究资料"
            onClick={()=>dialog.current?.showModal()}><BookOpen size={17}/><span>资料</span></button>
          <button className="button file-button" title="打开方案" aria-label="打开方案"
            onClick={()=>fileInput.current?.click()}><FolderOpen size={17}/><span>打开方案</span></button>
          <button className="button file-button" title="保存方案" aria-label="保存方案"
            onClick={onSave} disabled={!onSave}><Save size={17}/><span>保存方案</span></button>
          {exports.length>0 && <details className="export-menu" ref={exportMenu} onKeyDown={event=>{
            if (event.key==="Escape" && exportMenu.current) exportMenu.current.open=false;
          }}>
            <summary className="button primary" aria-label="导出"><span>导出</span><ArrowRight size={16}/></summary>
            <div className="export-items">
              {exports.map(({format,label,run,disabled})=>{
                const Icon=EXPORT_ICON[format];
                return <button key={format} disabled={disabled} onClick={()=>{
                  if (exportMenu.current) exportMenu.current.open=false;
                  run();
                }}><Icon size={17}/>{label}</button>;
              })}
            </div>
          </details>}
        </div>
      </header>
      <main className={"workspace workspace-staged"+(mode===null?" cmf-workspace":"")}>
        <div className="design-stagebar">
          <div className="design-stage-tabs" role="group" aria-label="设计阶段">
            {STAGES.map(stage=><button key={stage.id} type="button" aria-pressed={stages.active===stage.id}
              onClick={()=>stages.select(stage.id)}>{stage.label}</button>)}
          </div>
          {(stages.active==="crease" || stages.active==="solid") && <button className="button stage-sync" onClick={stages.sync}>
            <span>同步鞋形至{stages.active==="solid"?"折纸草图":"实体调校"}</span><ArrowRight size={15}/>
          </button>}
        </div>
        {children}
      </main>
      <footer className="app-footer"><span>{footer}</span><span>{mode===null?"鞋头 +X · 外侧 +Z":"mm / °"}</span></footer>
      <dialog ref={dialog} className="research-dialog" aria-labelledby="research-title" onClick={event=>{
        if (event.target===event.currentTarget) dialog.current?.close();
      }}>
        <div className="research-frame">
          <header><h2 id="research-title">研究资料</h2><button className="button icon-button" aria-label="关闭研究资料"
            onClick={()=>dialog.current?.close()}><X size={18}/></button></header>
          <article className="research-content">
            <ReactMarkdown components={{ a:({node: _node,...props})=><a {...props} target="_blank" rel="noreferrer"/> }}>
              {research}
            </ReactMarkdown>
          </article>
        </div>
      </dialog>
      {notice && (
        <div className={"notice"+(notice.error?" notice-error":"")} role={notice.error?"alert":"status"}>
          {notice.error?<FileUp size={17}/>:notice.text.includes("导出")?<Download size={17}/>:<FileJson size={17}/>}
          {notice.text}
          <button aria-label="关闭提示" className="button icon-button" onClick={()=>setNotice(null)}><X size={16}/></button>
        </div>
      )}
    </div>
  );
}
