import {hasNative,nativeEnabled} from './nativeClient';
import {NativeJobs,type Restore} from './NativeJobs';
import {cadDefs} from './cad/icons';
import {CadButton,CadHeader,CadIcon,useCadDesktop} from './cad/Cad';
import {CompactSheetPrint,SheetCad} from './cad/SheetCad';
import {CadVersionDialog} from './cad/CadVersionDialog';
import {SketchEditor} from './sketch/SketchEditor';
import {convertDwg,type CadVersion} from './cad/dwgVersions';
import {createPortal} from 'react-dom';
import {useReport} from './cad/PrintReport';
import {partLabel,runLabel,errorText,STUDIO_NAME} from './labels';
import {ModeSwitch,type StudioMode} from './components/StudioModes';
import {LinearWorkspace} from './linear/LinearWorkspace';
import {LoadingWorkspace} from './loading/LoadingWorkspace';
import {Comparison} from './comparison/Comparison';
import {useComparisonScreen} from './comparison/screen';
import {eligible,makeBatch,defaultSeconds,type Batch,type Row} from './comparison/model';
import { algorithms, localInfo, type Algorithm } from './algorithms';
import RotationControl from './components/RotationControl';
import {readRecovery,saveRecovery} from './storage/recovery';
import {useDismissibleMenu} from './components/useDismissibleMenu';
import { useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_SETTINGS, POLICY, defaultDXFLayers, rotationSummary, type Document, type Part, type Point, type Result, type RotationRule } from './model';
import { bounds } from './geometry/normalize';
import { netArea } from './geometry/validate';
import { pathData } from './geometry/path';
import { geometryTask } from './workers/geometryTask';
import {loadExample} from './datasets';
import { phaseImprovements, useSolver } from './workers/useSolver';
import type { ImportReview } from './import/sparrow';
import Workspace,{colors} from './components/Workspace';
import Modal from './components/Modal';
import SelectionControls from './components/SelectionControls';
import ShapeLibrary from './components/ShapeLibrary';
import ExamplePicker from './components/ExamplePicker';
import {displayLength,unitScale,type DisplayUnit} from './units';
import {selectionBounds,type GeometryEdit} from './geometry/manipulate';
import {isEditableTarget,preparationShortcut} from './geometry/gestures';
import {copyRefsFor,documentPlacements,duplicateCopies,removeCopies,rotateToNextOrientation,movePlacements,placementLayoutsEqual,syncQuantity,updatePlacements,withDocumentPlacements,type CopyRef} from './geometry/placements';

const emptyProject=(name='未命名项目'):Document=>({name,parts:[],settings:{...DEFAULT_SETTINGS}});
type ProjectSwitch={document:Document;result?:Result;warnings?:string[];saved?:boolean;nest?:boolean};
type SheetCadFormat='dxf'|'dwg';
type DrawingFormat='svg'|'pdf'|SheetCadFormat;
const rotationValue=(rule:RotationRule)=>rule.kind==='continuous'?'free':JSON.stringify([...new Set(rule.degrees.map(d=>((d%360)+360)%360))].sort((a,b)=>a-b));
const validQuantity=(n:number)=>Number.isInteger(n)&&n>=0&&n<=500;
function download(name:string,text:BlobPart,type='application/json') {
  const url=URL.createObjectURL(new Blob([text],{type})),link=document.createElement('a');
  link.href=url;link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
export default function App({initialDocument=emptyProject(),initialError='',loadDefaultExample=false}:{initialDocument?:Document;initialError?:string;loadDefaultExample?:boolean}) {
  const [mode,setMode]=useState<StudioMode>('2d');
  const isSheet=mode==='2d';
  const [incomingProject,setRestore]=useState<Restore>();
  const sheetPrint=useReport(isSheet,false);
  const cad=useCadDesktop();
  const [partFilter,setPartFilter]=useState('');
  const [projectKey,setProjectKey]=useState(0);
  const [doc,setDoc]=useState<Document>(()=>withDocumentPlacements(initialDocument)),[revision,setRevision]=useState(1),[selectedCopies,setSelectedCopies]=useState<CopyRef[]>([]);
  const [unusedSelection,setUnusedSelection]=useState<string[]>([]);
  // Safari clears the focus selection on mouse-up; preserve it for the first click only.
  const partAnchor=useRef(0),focusClick=useRef<HTMLInputElement|null>(null);
  const [busy,setBusy]=useState(false),[error,setError]=useState(initialError);
  const [fitRequest,setFitRequest]=useState(0);
  const [resultMode,setResultMode]=useState<'live'|'checked'>('live');
  const [threads,setThreads]=useState(0),[library,setLibrary]=useState(false),[examples,setExamples]=useState(false);
  const [sizeValid,setSizeValid]=useState(true);
  const [theme,setTheme]=useState<'system'|'light'|'dark'>(()=>{try{const saved=localStorage.getItem('sparrow-theme');return saved==='light'||saved==='dark'||saved==='system'?saved:'system';}catch{return 'system';}});
  useEffect(()=>{document.documentElement.dataset.theme=theme;try{localStorage.setItem('sparrow-theme',theme);}catch{/* The theme still works when storage is unavailable. */}},[theme]);
  const [unit,setUnit]=useState<DisplayUnit>(()=>{try{return localStorage.getItem('sparrow-units')==='in'?'in':'mm';}catch{return 'mm';}});
  useEffect(()=>{try{localStorage.setItem('sparrow-units',unit);}catch{/* 显示单位 work without persistence. */}},[unit]);
  const factor=unitScale(unit),length=(mm:number)=>(mm/factor).toLocaleString('zh-CN',{maximumFractionDigits:unit==='mm'?2:4});
  const inputLength=(mm:number)=>Number.isFinite(mm)?displayLength(mm,unit):'';
  const [panel,setPanel]=useState(true),[info,setInfo]=useState<'preferences'|'help'|'diagnostics'>();
  const [files,setFiles]=useState<{name:string;text:string}[]>(),[scale,setScale]=useState(1),[review,setReview]=useState<ImportReview>();
  const [tolerance,setTolerance]=useState(.01),[enclosed,setEnclosed]=useState<'holes'|'parts'>('holes');
  const [layers,setLayers]=useState<string[]>(),[availableLayers,setAvailableLayers]=useState<string[]>([]),[excludeIssues,setExcludeIssues]=useState(false);
  const [previewStale,setPreviewStale]=useState(false);
  const [importWarnings,setImportWarnings]=useState<string[]>([]);
  const [exportFormat,setExportFormat]=useState<DrawingFormat>('svg');
  const [sheetFormat,setSheetFormat]=useState<SheetCadFormat>();
  const [sheetError,setSheetError]=useState('');
  const sheetRequest=useRef<AbortController|null>(null);
  const [materialWidthFocused,setMaterialWidthFocused]=useState(false);
  const [nameDialog,setNameDialog]=useState<'new'|'rename'>(),[projectName,setProjectName]=useState('');
  const [pendingProject,setPendingProject]=useState<ProjectSwitch>();
  const [fileIntent,setFileIntent]=useState<'project'|'shapes'|'auto'>('auto');
  const projectInput=useRef<HTMLInputElement>(null),projectMenu=useRef<HTMLDetailsElement>(null);
  useDismissibleMenu(projectMenu);
  const [shape,setShape]=useState<'rectangle'|'circle'|'polygon'>(),[shapeWidth,setShapeWidth]=useState(40),[shapeHeight,setShapeHeight]=useState(30),[polygon,setPolygon]=useState<Point[]>();
  const [sketch,setSketch]=useState(false);
  const history=useRef<{doc:Document;geometry:boolean;selection:CopyRef[];unused:string[]}[]>([]),future=useRef<{doc:Document;geometry:boolean;selection:CopyRef[];unused:string[]}[]>([]),operation=useRef(0);
  const input=useRef<HTMLInputElement>(null),solver=useSolver();
  const fieldEdit=useRef<{key:string;document:Document}|undefined>(undefined);
  const [batch,setBatch]=useState<Batch>(),[compareOpen,setCompareOpen]=useState(false);
  const compareScreen=useComparisonScreen(compareOpen);
  const [batchId,setBatchId]=useState(0);
  const running=['Initializing','Running'].includes(solver.state),locked=running||busy||compareOpen;
  const result=solver.result?.documentRevision===revision?solver.result:undefined;
  const [exported,setExported]=useState<{document:Document;result?:Result}>(()=>({document:doc}));
  const [loadingExample,setLoadingExample]=useState(loadDefaultExample);
  const [browserSaved,setBrowserSaved]=useState<{document:Document;result?:Result;revision:number}>();
  const [recoveryReady,setRecoveryReady]=useState(false),[recoveryError,setRecoveryError]=useState('');
  useEffect(()=>{
    if(loadingExample)return;
    const worker=new Worker(new URL('./workers/solver-runtime.worker.ts',import.meta.url),{type:'module'});
    const timeout=setTimeout(()=>worker.terminate(),15_000);
    const done=()=>{clearTimeout(timeout);worker.terminate();};
    worker.onmessage=done;
    worker.onerror=event=>{event.preventDefault();done();};
    worker.postMessage({type:'preload',threads:crossOriginIsolated&&typeof SharedArrayBuffer!=='undefined'&&navigator.hardwareConcurrency>2?3:1});
    return done;
  },[loadingExample]);
  async function bladeProject() {
    const response=await fetch(import.meta.env.BASE_URL+'cad-blades.sparrow-project.json');
    if(!response.ok)throw Error('无法读取风机叶片示例。');
    const reply=await geometryTask({type:'import',runId:0,documentRevision:0,files:[{name:'cad-blades.sparrow-project.json',text:await response.text()}],scale:1});
    if(reply.type!=='import-review')throw Error('无法导入风机叶片示例。');
    return {...reply.review,saved:true};
  }
  async function openBlades(){
    if(locked)return;
    setBusy(true);cancelDefaultExample();
    try{requestProject(await bladeProject());}catch(e){setError(errorText(e));}finally{setBusy(false);}
  }
  const defaultExampleCancelled=useRef(false);
  function cancelDefaultExample() {defaultExampleCancelled.current=true;setLoadingExample(false);}
  useEffect(()=>{
    if(!loadDefaultExample)return;
    let disposed=false;
    void (async()=>{
      try {
        try {
          const saved=await readRecovery();
          if(disposed)return;
          if(defaultExampleCancelled.current){setRecoveryReady(true);return;}
          if(saved) {
            const reply=await geometryTask({type:'import',runId:0,documentRevision:0,files:[{name:'recovery.json',text:JSON.stringify(saved)}],scale:1});
            if(disposed)return;
            if(defaultExampleCancelled.current){setRecoveryReady(true);return;}
            if(reply.type!=='import-review')throw Error('无法恢复上次的项目。');
            switchProject({...reply.review,saved:false});
            setRecoveryReady(true);
            return;
          }
          setRecoveryReady(true);
        } catch {
          if(!disposed)setRecoveryError('浏览器无法保存项目，请导出项目以保留副本。');
        }
        if(new URLSearchParams(location.search).get('example')==='blades'){
          const sample=await bladeProject();
          if(!disposed&&!defaultExampleCancelled.current)switchProject(sample);
          return;
        }
        const imported=await loadExample('gardeyn2.json',AbortSignal.timeout(10000));
        if(disposed||defaultExampleCancelled.current)return;
        const prepared=await geometryTask({type:'prepare-layout',runId:0,documentRevision:0,document:imported.document,pinnedIds:[],compact:true});
        if(disposed||defaultExampleCancelled.current)return;
        if(prepared.type!=='normalized')throw Error('无法排列 gardeyn2.json 示例中的零件。');
        const document=withDocumentPlacements(prepared.document);
        setDoc(document);setExported({document});setFitRequest(n=>n+1);
      } catch(error) {
        if(!disposed&&!defaultExampleCancelled.current)setError(`示例加载失败。你仍可新建或导入项目。 ${errorText(error)}`);
      } finally {if(!disposed)setLoadingExample(false);}
    })();
    return ()=>{disposed=true;};
  },[loadDefaultExample]);
  const unexported=doc.name!==exported.document.name||doc.parts!==exported.document.parts||doc.placements!==exported.document.placements||Object.keys(doc.settings).some(key=>doc.settings[key as keyof typeof doc.settings]!==exported.document.settings[key as keyof typeof doc.settings])||result!==exported.result;
  const live=solver.live?.result.documentRevision===revision?solver.live:undefined;
  const showingLive=resultMode==='live'&&!!live;
  const selected=useMemo(()=>[...new Set([...selectedCopies.map(copy=>copy.partId),...unusedSelection])],[selectedCopies,unusedSelection]);
  const visibleResult=showingLive?live?.result:result;
  const canvasDocument=useMemo(()=>visibleResult?{...doc,placements:visibleResult.placements}:doc,[doc,visibleResult]);
  const chosen=doc.parts.find(p=>p.id===selected[0]);
  const mixedRotations=chosen&&doc.parts.some(part=>selected.includes(part.id)&&rotationValue(part.rotations)!==rotationValue(chosen.rotations));
  const selectedBox=useMemo(()=>selectionBounds(canvasDocument,selected,selectedCopies),[canvasDocument,selected,selectedCopies]);
  const invalidSettings=!sizeValid||!Number.isFinite(doc.settings.materialWidthMm)||doc.settings.materialWidthMm<=0||doc.settings.materialWidthMm>100_000||!Number.isFinite(doc.settings.clearanceMm)||doc.settings.clearanceMm<0||doc.settings.clearanceMm>=doc.settings.materialWidthMm||doc.parts.some(p=>!validQuantity(p.quantity))||doc.parts.reduce((n,p)=>n+p.quantity,0)>500;
  const recoveryResult=running?undefined:result;
  const browserSavePending=browserSaved?.document!==doc||browserSaved?.result!==recoveryResult||browserSaved?.revision!==revision;
  const browserSaveState=recoveryError?'error':!recoveryReady||loadingExample?'loading':invalidSettings||!!polygon?.length?'unsaved':browserSavePending?'saving':'saved';
  const browserSaveLabel={error:'未保存到浏览器',loading:'正在加载项目…',unsaved:'未保存到浏览器',saving:'正在保存…',saved:'已保存到浏览器'}[browserSaveState];
  useEffect(()=>{
    if(!recoveryReady||loadingExample||invalidSettings||!doc.name.trim())return;
    const project={...doc,...(recoveryResult?{placements:recoveryResult.placements,result:recoveryResult}:{}),schemaVersion:1 as const,revision};
    let written=false,active=true;
    const write=()=>{
      if(written)return;written=true;
      void saveRecovery(project).then(()=>{if(active){setBrowserSaved({document:doc,result:recoveryResult,revision});setRecoveryError('');}},()=>{if(active)setRecoveryError('无法将更改保存在此浏览器中，请导出项目以保留副本。');});
    };
    const timer=setTimeout(write,500);
    const hidden=()=>{if(document.visibilityState==='hidden')write();};
    window.addEventListener('pagehide',write);document.addEventListener('visibilitychange',hidden);
    return ()=>{active=false;clearTimeout(timer);window.removeEventListener('pagehide',write);document.removeEventListener('visibilitychange',hidden);};
  },[doc,recoveryResult,revision,loadingExample,recoveryReady,invalidSettings]);
  useEffect(()=>{
    if(running||!result) return;
    const next=withDocumentPlacements(doc,result.placements);
    if(!placementLayoutsEqual(doc,next)) setDoc(next);
  },[running,result,doc]);
  useEffect(()=>{if(!running&&result)setResultMode('checked');},[running,result]);
  function commit(next:Document,geometry=true,field?:string,preserveComparison=false) {
    const parts=new Map(next.parts.map(part=>[part.id,part]));
    const placements=next.placements?.filter(copy=>parts.has(copy.partId)&&copy.copyIndex<(Number.isInteger(parts.get(copy.partId)!.quantity)?Math.max(0,parts.get(copy.partId)!.quantity):1));
    let canonical:Document;
    try {canonical=withDocumentPlacements({...next,placements});} catch(error) {setError(errorText(error));return;}
    setUnusedSelection(previous=>previous.filter(id=>canonical.parts.some(part=>part.id===id&&part.quantity===0)));
    setSelectedCopies(previous=>previous.filter(copy=>canonical.parts.some(part=>part.id===copy.partId&&copy.copyIndex<part.quantity)));
    // Keep live field feedback, but record only the value before this editing session.
    if(!field||fieldEdit.current?.key!==field||fieldEdit.current.document!==doc)
      history.current=[...history.current.slice(-49),{doc,geometry,selection:selectedCopies,unused:unusedSelection}];
    fieldEdit.current=field?{key:field,document:canonical}:undefined;future.current=[];
    cancelDefaultExample();setDoc(canonical);setError('');
    if(!preserveComparison)setBatch(undefined);
    if(geometry) {setRevision(r=>r+1);solver.invalidate();}
  }
  async function prepareDocument(next:Document,pinnedIds:string[]=[],compact=false) {
    const reply=await geometryTask({type:'prepare-layout',runId:++operation.current,documentRevision:revision,document:next,pinnedIds,compact});
    if(reply.type!=='normalized')throw Error('无法在准备图中排列零件。');
    const parts=next.parts.map((part,i)=>({...part,preparationPosition:reply.document.parts[i].preparationPosition}));
    const placements=documentPlacements(next).map(placement=>{
      const before=next.parts.find(part=>part.id===placement.partId)!.preparationPosition;
      const after=parts.find(part=>part.id===placement.partId)!.preparationPosition;
      return {...placement,xMm:placement.xMm+after[0]-before[0],yMm:placement.yMm+after[1]-before[1]};
    });
    return withDocumentPlacements({...next,parts},placements);
  }
  function restore(redo=false) {
    if(locked) return;
    fieldEdit.current=undefined;
    const from=redo?future:history,to=redo?history:future,entry=from.current.pop();
    if(!entry) return;
    to.current.push({doc,geometry:entry.geometry,selection:selectedCopies,unused:unusedSelection});setDoc(withDocumentPlacements(entry.doc));
    setUnusedSelection(entry.unused);setBatch(undefined);
    setSelectedCopies(entry.selection.filter(copy=>entry.doc.parts.some(part=>part.id===copy.partId&&copy.copyIndex<part.quantity)));
    if(entry.geometry) {setRevision(r=>r+1);solver.invalidate();}
  }
  useEffect(()=>{
    if(nativeEnabled()||(solver.state!=='Initializing'&&solver.state!=='Running'))return;
    const leave=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue='';};
    window.addEventListener('beforeunload',leave);return ()=>window.removeEventListener('beforeunload',leave);
  },[solver.state]);
  function copySelection(){
    if(!selectedCopies.length)return;
    try {
      const next=duplicateCopies(canvasDocument,selectedCopies),oldCounts=new Map(doc.parts.map(part=>[part.id,part.quantity]));
      commit(next);setSelectedCopies(documentPlacements(next).filter(copy=>copy.copyIndex>=oldCounts.get(copy.partId)!).map(({partId,copyIndex})=>({partId,copyIndex})));
    }catch(error){setError(errorText(error));}
  }
  function removeSelection(){
    if(!selectedCopies.length)return;
    commit(removeCopies(canvasDocument,selectedCopies));setSelectedCopies([]);
  }
  function rotateSelection(){
    try{
      const next=rotateToNextOrientation(canvasDocument,selectedCopies.length?selectedCopies:copyRefsFor(doc,selected));
      if(!placementLayoutsEqual(canvasDocument,next))commit(next);
    }catch(error){setError(errorText(error));}
  }
  useEffect(()=>{
    if(!isSheet)return;
    const key=(e:KeyboardEvent)=>{try {
      if(document.querySelector('dialog[open]'))return;
      const editable=isEditableTarget(e.target);
      if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='z'&&!editable) {e.preventDefault();restore(e.shiftKey);return;}
      if(e.key==='Escape') {setUnusedSelection([]);setSelectedCopies([]);setPolygon(undefined);}
      if(e.key==='Enter'&&polygon&&!locked&&!editable) {e.preventDefault();void addShape('polygon');return;}
      if(editable||locked||e.altKey||!selected.length)return;
      if(e.key==='Backspace'||e.key==='Delete') {e.preventDefault();removeSelection();return;}
      if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='d') {
        e.preventDefault();copySelection();return;
      }
      if(e.metaKey||e.ctrlKey)return;
      if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)&&selectedCopies.length) {
        e.preventDefault();const step=e.shiftKey?10:1;
        commit(movePlacements(canvasDocument,selectedCopies,[e.key==='ArrowLeft'?-step:e.key==='ArrowRight'?step:0,e.key==='ArrowUp'?step:e.key==='ArrowDown'?-step:0]),true,'nudge');return;
      }
      const action=preparationShortcut(e.key);
      const refs=selectedCopies.length?selectedCopies:copyRefsFor(doc,selected);
      if(action==='rotate'&&selectedBox){e.preventDefault();rotateSelection();return;}
      if(action!=='increase-quantity'&&action!=='decrease-quantity')return;
      const parts=doc.parts.filter(part=>selected.includes(part.id));
      if(!parts.length||parts.some(part=>!validQuantity(part.quantity)))return;
      const delta=action==='increase-quantity'?1:-1,total=doc.parts.reduce((sum,part)=>sum+part.quantity,0);
      if(delta>0?(total+parts.length>500||parts.some(part=>part.quantity>=500)):parts.some(part=>part.quantity<=0))return;
      e.preventDefault();
      const parents=parts.flatMap(part=>{const copy=refs.find(copy=>copy.partId===part.id);return copy?[copy]:[];});
      if(delta>0) {
        const duplicated=parents.length?duplicateCopies(canvasDocument,parents):canvasDocument;
        const next=syncQuantity({...duplicated,parts:duplicated.parts.map(part=>unusedSelection.includes(part.id)?{...part,quantity:1}:part)});commit(next);setUnusedSelection([]);
        setSelectedCopies(parts.map(part=>({partId:part.id,copyIndex:part.quantity})));
      } else {
        const next=removeCopies(canvasDocument,parents);commit(next);
        setSelectedCopies(parents.filter(copy=>next.parts.find(part=>part.id===copy.partId)!.quantity>0)
          .map(copy=>({...copy,copyIndex:Math.min(copy.copyIndex,next.parts.find(part=>part.id===copy.partId)!.quantity-1)})));
      }
    }catch(error){setError(errorText(error));}};
    const endNudge=()=>{if(fieldEdit.current?.key==='nudge')fieldEdit.current=undefined;};
    window.addEventListener('keydown',key);window.addEventListener('keyup',endNudge);window.addEventListener('blur',endNudge);
    return ()=>{window.removeEventListener('keydown',key);window.removeEventListener('keyup',endNudge);window.removeEventListener('blur',endNudge);};
  });
  async function run(document=doc,rev=revision) {
    const requestedAt=performance.now();
    setBusy(true);setError('');setResultMode('live');
    const id=++operation.current;
    try {
      const reply=await geometryTask({type:'normalize',runId:id,documentRevision:rev,document});
      if(id!==operation.current || reply.type!=='normalized') return;
      solver.start(reply.document,rev,threads||undefined,requestedAt);
    } catch(e) {setError(errorText(e));} finally {if(id===operation.current)setBusy(false);}
  }
  async function openFiles(list:FileList|File[],intent:'project'|'shapes'|'auto'='auto') {
    if(!isSheet||locked) return;
    const batch=Array.from(list);
    if(batch.some(f=>f.size>(/\.zip$/i.test(f.name)?25:10)*1024*1024)||batch.reduce((n,f)=>n+f.size,0)>25*1024*1024) {setError('每张图纸最大为 10 MiB，单个项目 ZIP 或每批导入文件的总大小不得超过 25 MiB。');return;}
    if(!batch.length)return;cancelDefaultExample();setBusy(true);setError('');
    try{const read=await Promise.all(batch.map(async f=>({name:f.name,text:/\.zip$/i.test(f.name)?(await import('./zip')).projectArchiveText(new Uint8Array(await f.arrayBuffer())):await f.text()})));setFileIntent(intent);setReview(undefined);setScale(1);setLayers(undefined);setAvailableLayers([]);setExcludeIssues(false);setFiles(read);}
    catch(e){setError(errorText(e));}finally{setBusy(false);}
  }
  async function preview() {
    if(!files) return;setBusy(true);setError('');setExcludeIssues(false);
    try {const reply=await geometryTask({type:'import',runId:++operation.current,documentRevision:revision,files,scale,tolerance,enclosed,layers});if(reply.type==='import-review'){setReview(reply.review);setPreviewStale(false);setAvailableLayers(reply.review.layers??[]);}}
    catch(e){setError(errorText(e));}finally{setBusy(false);}
  }
  async function addParts(parts:Part[],warnings:string[]=[]) {
    cancelDefaultExample();
    const reply=await geometryTask({type:'normalize',runId:++operation.current,documentRevision:revision,document:{...doc,parts:[...doc.parts,...parts]}});
    if(reply.type!=='normalized')throw Error('无法添加这些零件。');
    const next=await prepareDocument(reply.document,doc.parts.map(p=>p.id));
    commit(next);
    setUnusedSelection([]);setSelectedCopies(copyRefsFor(next,parts.map(part=>part.id)));setImportWarnings(previous=>[...previous,...warnings]);
  }
  function openSketch(){
    if(locked||polygon)return;
    setShape(undefined);
    setSketch(true);
  }
  async function addSketch(part:Part){
    if(locked)throw Error('请等待当前任务完成后再添加零件。');
    setBusy(true);
    try{
      await addParts([part]);
      setError('');setPartFilter('');setFitRequest(n=>n+1);
    }finally{setBusy(false)}
  }
  function switchProject(next:ProjectSwitch) {
    setPartFilter('');setProjectKey(k=>k+1);
    cancelDefaultExample();
    const nextRevision=revision+1,checked=next.result?{...next.result,documentRevision:nextRevision}:undefined;
    const document=withDocumentPlacements(next.document,checked?.placements ?? next.document.placements);
    ++operation.current;solver.invalidate();setRevision(nextRevision);setDoc(document);setBatch(undefined);
    history.current=[];future.current=[];fieldEdit.current=undefined;partAnchor.current=0;setUnusedSelection([]);setSelectedCopies([]);setPolygon(undefined);setFiles(undefined);setReview(undefined);setPendingProject(undefined);setError('');setImportWarnings(next.warnings??[]);setFitRequest(n=>n+1);setResultMode(checked?'checked':'live');
    if(checked)solver.load(checked);
    setExported({document:next.saved?document:withDocumentPlacements(emptyProject()),result:next.saved?checked:undefined});
    if(next.nest)void run(document,nextRevision);
  }
  function requestProject(next:ProjectSwitch) {
    if(unexported||polygon?.length)setPendingProject(next);else switchProject(next);
  }
  const openingSparrowProject=fileIntent==='project'&&files?.length===1&&!!review?.document.parts.length&&review.document.parts.every(part=>part.source.format==='sparrow');
  async function accept(asProject=openingSparrowProject) {
    if(!review||previewStale||(!review.replace&&!review.document.parts.length)||review.issues?.length&&!excludeIssues)return;
    setBusy(true);setError('');
    try {
      if(review.replace){
        // A saved project already contains its exact per-copy layout. Preserve
        // those coordinates and angles byte-for-byte instead of re-running the
        // preparation arranger and introducing floating-point drift.
        requestProject({document:review.document,result:review.result,warnings:review.warnings,saved:true});
      } else if(asProject){
        const document=await prepareDocument(review.document,[],true);
        requestProject({document,result:review.result,warnings:review.warnings,saved:false});
      }
      else{await addParts(review.document.parts,review.warnings);setFiles(undefined);setReview(undefined);setFitRequest(n=>n+1);}
    }catch(e){setError(errorText(e));}finally{setBusy(false);}
  }
  function editPart(change:Partial<Part>,geometry=true,field?:string) {if(chosen)commit({...doc,parts:doc.parts.map(p=>selected.includes(p.id)?{...p,...change}:p)},geometry,field);}
  function positionSelection(axis:0|1,value:number) {
    if(!selectedBox||locked)return;
    const delta=value-selectedBox[axis];
    const refs=selectedCopies.length?selectedCopies:copyRefsFor(doc,selected);
    commit(movePlacements(canvasDocument,refs,axis===0?[delta,0]:[0,delta]));
  }
  async function transformSelection(edit:GeometryEdit,refs=selectedCopies.length?selectedCopies:copyRefsFor(doc,selected)) {
    if(locked||!selected.length)return;setBusy(true);setError('');
    try {
      const reply=await geometryTask({type:'edit-selection',runId:++operation.current,documentRevision:revision,document:canvasDocument,ids:selected,edit,refs});
      if(reply.type==='normalized')commit(reply.document);
    }catch(e){setError(errorText(e));}finally{setBusy(false);}
  }
  async function addShape(kind:'rectangle'|'circle'|'polygon') {
    cancelDefaultExample();setBusy(true);setError('');
    try {
      const reply=await geometryTask({type:'shape',runId:++operation.current,documentRevision:revision,shape:kind,width:shapeWidth,height:shapeHeight,points:polygon});
      if(reply.type==='part') {
        await addParts([reply.part]);setShape(undefined);setPolygon(undefined);
      }
    }catch(e){setError(errorText(e));}finally{setBusy(false);}
  }
  const exportBlockedReason=busy?'请等待当前操作完成。':invalidSettings?'请先修正无效的设置，再下载。':showingLive?'请切换到“最佳合格方案”再下载。':running&&!result?'请等待生成合格方案后再下载。':undefined;
  function closeSheetExport(){
    sheetRequest.current?.abort();
    setSheetFormat(undefined);
    setSheetError('');
  }
  async function exportLayout(format:DrawingFormat,year?:CadVersion) {
    if(exportBlockedReason||sheetRequest.current){
      if(sheetFormat&&exportBlockedReason)setSheetError(exportBlockedReason);
      return;
    }
    const isCad=format==='dxf'||format==='dwg';
    if(isCad&&!year){setSheetFormat(format);return;}
    const controller=isCad?new AbortController():undefined;
    if(controller)sheetRequest.current=controller;
    setSheetError('');
    setBusy(true);setError('');
    try {
      // Use the original, geometry-checked cutting contours for both CAD formats.
      // The local DWG writer accepts a 2007 DXF snapshot regardless of the requested output year.
      const reply=await geometryTask({type:'export',runId:++operation.current,documentRevision:revision,
        document:canvasDocument,result,dxfVersion:format==='dxf'?year:undefined});
      if(reply.type==='export-result'&&!controller?.signal.aborted){
        const name=`${exportName}.${format}`;
        if(format==='dwg'){
          const input=new Blob([reply.bundle.dxf.replace(/\r?\n/g,'\r\n')],{type:'application/dxf'});
          const file=await convertDwg('sheet',input,year!,controller!.signal);
          if(controller!.signal.aborted)return;
          download(name,file,'image/vnd.dwg');
        }else{
          const content=format==='pdf'?await (await import('./export/pdf')).exportPDF(reply.bundle.svg):reply.bundle[format];
          download(name,content,format==='pdf'?'application/pdf':format==='svg'?'image/svg+xml':'application/dxf');
        }
        if(isCad)setSheetFormat(undefined);
      }
    } catch(e){
      if(controller?.signal.aborted)return;
      if(isCad)setSheetError(e instanceof TypeError&&format==='dwg'?'转换组件暂时无法加载，请检查网络或导出 DXF。':errorText(e));
      else setError(errorText(e));
    }finally{
      if(controller)sheetRequest.current=null;
      setBusy(false);
    }
  }
  async function diagnostics() {
    const {zip}=await import('./zip');
    const {reproductionFiles}=await import('./export/diagnostics');
    const {logs=[],droppedLogs=0,...details}=solver.diagnostics.current??{};
    download('sparrow-studio-diagnostics.zip',zip([
      {name:'diagnostics.json',data:JSON.stringify({document:doc,documentRevision:revision,policy:POLICY,importWarnings,...details,droppedLogs,result},null,2)},
      ...reproductionFiles(solver.diagnostics.current),
      {name:'solver.log',data:(droppedLogs?`[已略去前 ${droppedLogs} 条消息]\n`:'')+logs.join('\n')+'\n'},
    ]),'application/zip');setInfo('diagnostics');
  }
  async function exportProject() {
    if(locked)return false;setBusy(true);setError('');
    try {
      const reply=await geometryTask({type:'archive',runId:++operation.current,documentRevision:revision,document:doc,result});
      if(reply.type!=='archive-result')throw Error('无法导出项目。');
      download(`${exportName}.zip`,reply.archive,'application/zip');setExported({document:doc,result});return true;
    }catch(e){setError(errorText(e));return false;}finally{setBusy(false);}
  }
  const exportName=STUDIO_NAME+'_'+(doc.name.trim().replace(/[<>:"/\\|?*\x00-\x1f]/g,'-').replace(/[. ]+$/g,'').slice(0,100)||'project');
  const totalArea=useMemo(()=>doc.parts.reduce((n,p)=>n+netArea(p)*p.quantity,0),[doc.parts]);
  const utilization=result?totalArea/(doc.settings.materialWidthMm*result.usedLengthMm)*100:0;
  const [narrow,setNarrow]=useState(()=>matchMedia('(max-width:699px)').matches);
  useEffect(()=>{
    const media=matchMedia('(max-width:699px)');
    const resize=()=>setNarrow(media.matches);
    media.addEventListener('change',resize);
    return ()=>media.removeEventListener('change',resize);
  },[]);
  const algorithm=doc.settings.algorithm??'sparrow';
  const local=algorithm!=='sparrow';
  function compare() {
    setBatch(makeBatch(doc,revision,threads||undefined));
    setBatchId(n=>n+1);setCompareOpen(true);
  }
  function applyComparison(row:Row) {
    if(!batch||!eligible(row))return;
    const next=withDocumentPlacements({...doc,settings:{...doc.settings,algorithm:row.engine}},row.result.placements);
    commit(next,true,undefined,true);
    solver.load({...row.result,documentRevision:revision+1});
    setResultMode('checked');setFitRequest(n=>n+1);
    setSelectedCopies([]);setUnusedSelection([]);setCompareOpen(false);
  }
  const compareButton=<button className="compare-launch" onClick={compare}
    title={'按相同参数同时运行 6 种算法，实时对比排样效果，每种最多 '+(doc.settings.timeLimitSeconds??defaultSeconds)+' 秒'}
    disabled={locked||loadingExample||invalidSettings||!doc.parts.some(part=>part.quantity>0)||!!polygon}>
    <svg aria-hidden="true" width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
      <path d="M3 3v14h14M7 13V9m4 4V4m4 9V7"/>
    </svg>一键对比
  </button>;
  const algorithmPicker=<label className="algorithm-picker">排样算法
    <select disabled={locked||loadingExample||!!polygon} value={algorithm}
      onChange={e=>commit({...doc,settings:{...doc.settings,algorithm:e.target.value as Algorithm}})}>
      {Object.entries(algorithms).map(([id,name])=><option value={id} key={id}>{name}</option>)}
    </select>
  </label>;
  const improvement=!local&&result&&phaseImprovements(solver.diagnostics.current?.history??[],result.usedLengthMm);
  const drawing=<>
      <section className="drawing-panel">
        <Workspace optimizing={running} onSelectCopies={copies=>{setUnusedSelection([]);setSelectedCopies(copies);}} materialWidthFocused={materialWidthFocused} unit={unit} fitRequest={fitRequest} document={canvasDocument} result={visibleResult} live={showingLive?live:undefined} selected={selected} selectedCopies={selectedCopies} disabled={locked} onTransform={transformSelection}
          polygon={polygon} onDraw={point=>{if(!locked)setPolygon(p=>[...(p??[]),point]);}}
          onSelect={(copy,toggle)=>{setUnusedSelection([]);if(!copy){setSelectedCopies([]);return;}const key=`${copy.partId}:${copy.copyIndex}`,already=selectedCopies.some(p=>`${p.partId}:${p.copyIndex}`===key);const nextCopies=toggle?(already?selectedCopies.filter(p=>`${p.partId}:${p.copyIndex}`!==key):[...selectedCopies,copy]):already?selectedCopies:[copy];setSelectedCopies(nextCopies);}}
          onMove={positions=>{const current=documentPlacements(canvasDocument);const updates=positions.map(position=>{const previous=current.find(p=>p.partId===position.partId&&p.copyIndex===position.copyIndex);return previous?{...previous,xMm:position.position[0],yMm:position.position[1]}:undefined;}).filter((position):position is NonNullable<typeof position>=>!!position);commit(updatePlacements(canvasDocument,updates));}}/>
        {!doc.parts.length&&!polygon&&<div className="empty-project"><h2>项目中还没有零件</h2><p>可绘制零件、导入 SVG、DXF 或 JSON 文件，也可从零件库中添加零件。</p><div className="empty-project-actions">{!cad&&<button disabled={locked} onClick={()=>input.current?.click()}>导入零件</button>}<button onClick={()=>setExamples(true)}>选择示例</button></div></div>}
        {polygon&&<div className="polygon-actions"><span>{polygon.length} 个顶点</span><button disabled={locked||polygon.length<3} onClick={()=>void addShape('polygon')}>完成多边形</button><button onClick={()=>setPolygon(undefined)}>取消绘制</button></div>}
        {(live||result)&&<div className={`result-details${showingLive?' live-details':''}`}><div className="result-mode" role="group" aria-label="结果显示"><button aria-pressed={resultMode==='live'} disabled={!live} onClick={()=>setResultMode('live')}>{running&&<i className="live-dot" aria-hidden="true"/>}实时搜索</button><button aria-pressed={resultMode==='checked'} disabled={!result} onClick={()=>setResultMode('checked')}>最佳合格方案</button></div>{showingLive&&<div className="result-copy"><span>{!local&&<i className="overlap-key"/>}{local?'已校验方案':'红色表示重叠'}</span><p>{local?'当前显示最新的合格方案。':'搜索过程中的零件可能重叠。'}</p></div>}</div>}
        {solver.liveError&&<p className="field-error">无法实时预览。{errorText(solver.liveError)}</p>}
      </section>
  </>;
  const editSelection=<>
        {chosen&&!running&&<aside className="selection-panel" aria-label="零件属性"><div className="panel-title"><h2>零件属性</h2><button aria-label="取消选择" onClick={()=>{setUnusedSelection([]);setSelectedCopies([]);}}>×</button></div><section className="part-settings">{selected.length===1?<label>名称<input data-undo-field value={chosen.name} disabled={locked} onChange={e=>editPart({name:e.target.value},false,`name:${chosen.id}`)}/></label>:<h2>已选中 {selected.length} 种零件</h2>}
          {selectedBox?<SelectionControls key={JSON.stringify(selectedCopies)} unit={unit} box={selectedBox} disabled={locked} onPosition={positionSelection} onSize={(axis,value)=>void transformSelection({kind:'scale',factor:value/(selectedBox[axis+2]-selectedBox[axis]),pivot:[selectedBox[0],selectedBox[1]]})} onRotate={degrees=>void transformSelection({kind:'rotate',degrees,pivot:[(selectedBox[0]+selectedBox[2])/2,(selectedBox[1]+selectedBox[3])/2]})} onValidity={setSizeValid}/>:<p className="muted">未选中副本。请增加零件数量，再移动零件或调整尺寸。</p>}
          <RotationControl key={JSON.stringify([selected,mixedRotations,chosen.rotations])} rule={chosen.rotations} mixed={!!mixedRotations} disabled={locked} onChange={rotations=>editPart({rotations})}/>

        </section></aside>}
  </>;
  const partsList=<>
        <div className="parts-list">{doc.parts.map((p,i)=>{if(cad&&partFilter&&!(partFilter==='chosen'?selected.includes(p.id):partFilter==='used'?p.quantity>0:partFilter==='zero'?p.quantity===0:partLabel(p).toLowerCase().includes(partFilter.slice(1).toLowerCase())))return null;
          const b=bounds(p.outer);return <div key={p.id} className={`part-row ${selected.includes(p.id)?'selected':''}`}>
          <button className="part-select" aria-pressed={selected.includes(p.id)} onClick={e=>{
            const additive=e.metaKey||e.ctrlKey;
            let next:string[];
            if(e.shiftKey){
              const range=doc.parts.slice(Math.min(partAnchor.current,i),Math.max(partAnchor.current,i)+1).map(part=>part.id);
              next=additive?[...new Set([...selected,...range])]:range;
            }else{
              partAnchor.current=i;
              next=additive?(selected.includes(p.id)?selected.filter(id=>id!==p.id):[...selected,p.id]):[p.id];
            }
            setSelectedCopies(copyRefsFor(doc,next));
            setUnusedSelection(next.filter(id=>doc.parts.some(part=>part.id===id&&part.quantity===0)));
          }}>
            <svg aria-hidden="true" viewBox={`${b[0]-2} ${-b[3]-2} ${b[2]-b[0]+4} ${b[3]-b[1]+4}`}><path d={pathData([p.outer,...p.holes])} transform="scale(1 -1)" fillRule="evenodd" fill={cad?'var(--cad-thumb)':colors[i%colors.length]}/></svg>
            <span>{partLabel(p)}<small>{length(b[2]-b[0])} × {length(b[3]-b[1])} {unit}</small><small className="rotation-summary">{rotationSummary(p.rotations)}</small></span>
          </button><input data-undo-field aria-label={`零件数量 · ${partLabel(p)}`} type="number" min="0" max="500" aria-invalid={!validQuantity(p.quantity)} value={Number.isFinite(p.quantity)?p.quantity:''} disabled={locked} onChange={e=>commit(syncQuantity({...doc,parts:doc.parts.map(part=>part.id===p.id?{...part,quantity:e.target.valueAsNumber}:part)}),true,`quantity:${p.id}`)}/>
          <button className="remove-part" aria-label={`移除 ${partLabel(p)}`} title={`移除 ${partLabel(p)} 及其所有副本`} disabled={locked} onClick={()=>commit({...doc,parts:doc.parts.filter(part=>part.id!==p.id)})}><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/></svg></button>
          {!validQuantity(p.quantity)&&<small role="alert" className="field-error quantity-error">请输入 0 到 500 之间的整数。</small>}
        </div>;})}</div>
        {doc.parts.reduce((n,p)=>n+(Number.isFinite(p.quantity)?p.quantity:0),0)>500&&<p role="alert" className="field-error quantity-total">零件总数超过 500 件，请减少数量后再继续。</p>}
        {doc.parts.some(part=>part.quantity===0)&&<button className="text-button clear-unused" disabled={locked} onClick={()=>commit({...doc,parts:doc.parts.filter(part=>part.quantity!==0)})}>移除数量为零的零件</button>}
  </>;
  const materialWidth=<>
          <label>材料幅宽 <span>{unit}</span><input data-undo-field type="number" min={0.001/factor} max={100000/factor} step="any" value={inputLength(doc.settings.materialWidthMm)} onFocus={()=>setMaterialWidthFocused(true)} onBlur={()=>setMaterialWidthFocused(false)} disabled={locked} onChange={e=>commit({...doc,settings:{...doc.settings,materialWidthMm:e.target.valueAsNumber*factor}},true,'material-width')}/></label>
  </>;
  const clearance=<>
          <label>间距 <span>{unit}</span><input data-undo-field type="number" min="0" step="any" value={inputLength(doc.settings.clearanceMm)} disabled={locked} onChange={e=>commit({...doc,settings:{...doc.settings,clearanceMm:e.target.valueAsNumber*factor}},true,'clearance')}/></label>
  </>;
  const limit=<>
          <label>停止条件<select value={doc.settings.timeLimitSeconds??'auto'} disabled={locked} onChange={e=>commit({...doc,settings:{...doc.settings,timeLimitSeconds:e.target.value==='auto'?null:Number(e.target.value) as 10|30|60|120|300|600}},false)}><option value="auto">自动</option>{[10,30,60,120,300,600].map(s=><option value={s} key={s}>{s<60?`最多 ${s} 秒`:`最多 ${s/60} 分钟`}</option>)}</select></label>
  </>;
  const widthWarn=<>
          {(!Number.isFinite(doc.settings.materialWidthMm)||doc.settings.materialWidthMm<=0||doc.settings.materialWidthMm>100_000)&&<small role="alert" className="field-error">材料幅宽必须大于 0，且不能超过 {length(100000)} {unit}。</small>}
  </>;
  const gapWarn=<>
          {(!Number.isFinite(doc.settings.clearanceMm)||doc.settings.clearanceMm<0||doc.settings.clearanceMm>=doc.settings.materialWidthMm)&&<small role="alert" className="field-error">间距必须大于或等于 0，且小于材料幅宽。</small>}
  </>;
  const gapHint=<>
          {doc.settings.clearanceMm>0&&<small>材料四周同样预留 {length(doc.settings.clearanceMm)} {unit}。间距不含割缝补偿。</small>}
  </>;
  const options=<>
          {!local?<><details className="solver-options"><summary>求解器选项</summary><label>搜索预设<select disabled={locked} value={doc.settings.solverPreset??'standard'} aria-describedby="preset-description" onChange={e=>commit({...doc,settings:{...doc.settings,solverPreset:e.target.value as 'standard'|'fast'}},false)}><option value="standard">标准</option><option value="fast">快速</option></select></label><small id="preset-description">{doc.settings.solverPreset==='fast'?'优先快速找到较好的方案。贪心搜索可能会错过更优方案。':'更充分地搜索，争取找到用料更少的方案。'}</small><label>求解线程数<select disabled={locked} value={threads} onChange={e=>{setThreads(Number(e.target.value));setBatch(undefined);}}><option value={0}>自动</option>{[1,2,3].map(n=><option key={n} value={n}>{n}</option>)}</select></label>{solver.workers&&<small>上次初始化使用了 {solver.workers.actual} 个求解线程。{solver.workers.reason&&` ${solver.workers.reason}`}</small>}<small>{crossOriginIsolated?'自动模式会预留一个处理器核心，最多使用 3 个线程。':'当前浏览器会话使用单线程。'}</small></details>
          <small>搜索长时间没有改进时自动停止，也可随时手动停止。</small></>:
          <small className="algorithm-note">{localInfo[algorithm]} {doc.settings.timeLimitSeconds===null?'自动模式最多运行 30 秒。':''}
          {algorithm!=='packingsolver'&&doc.parts.some(p=>p.rotations.kind==='continuous'&&p.quantity>0)?'自由旋转时按离散角度采样。':''}
          仅显示通过校验的完整方案。</small>}
  </>;
  const previous=<>
{batch&&<button className="text-button compare-last" disabled={locked||!!polygon} onClick={()=>setCompareOpen(true)}>查看上次对比</button>}
  </>;
  const status=<>
      <div className="run-status"><span className="status-symbol" aria-hidden="true"><i className={running||busy?'active':undefined}/></span><span role="status" className="run-state"><span>{busy?'正在检查输入':loadingExample?'正在加载示例…':runLabel(solver.state,solver.phase,solver.skipping)}</span>{(running||solver.state==='Complete'||solver.state==='Stopped')&&<span className="run-elapsed">{solver.elapsed.toFixed(1)} s</span>}</span>{local&&<small className="worker-status local-engine" title={algorithms[algorithm]}>{algorithm==='irregular'?'2D-Irregular · BLF':algorithms[algorithm]}</small>}{solver.workers&&<small className="worker-status" title={solver.workers.reason} data-worker-count={solver.workers.actual}>{`${solver.workers.actual} 个求解线程`}{solver.workers.requested?` / 请求 ${solver.workers.requested} 个`:' · 自动'}{solver.workers.reason&&' · 已降级'}</small>}</div>
  </>;
  const metrics=<>
      <div className="metrics"><span>{showingLive?'最佳合格长度':'用料长度'} <strong>{result?`${length(result.usedLengthMm)} ${unit}`:'—'}</strong></span><span>材料利用率 <strong>{result?`${utilization.toFixed(2)}%`:'—'}</strong></span>{improvement&&<span title="探索阶段以首个合格方案为基准，压缩阶段以探索得到的最佳方案为基准，分别计算用料长度的缩短比例。">节省比例（探索 / 压缩） <strong>{improvement.explore.toFixed(1)}% / {improvement.compress.toFixed(1)}%</strong></span>}</div>
  </>;
  const output=<>
      <div className="export-actions">
        <select aria-label="导出格式" value={exportFormat} onChange={e=>setExportFormat(e.target.value as DrawingFormat)}>
          <option value="svg">SVG</option><option value="dxf">DXF</option><option value="dwg">DWG</option><option value="pdf">PDF</option>
        </select>
        <span className="download-control" tabIndex={exportBlockedReason?0:undefined} aria-describedby={exportBlockedReason?'download-tooltip':undefined}>
          <button disabled={!!exportBlockedReason} className="primary" aria-haspopup={exportFormat==='dxf'||exportFormat==='dwg'?'dialog':undefined}
            onClick={()=>void exportLayout(exportFormat)}>下载 {exportFormat.toUpperCase()}</button>
          {exportBlockedReason&&<span id="download-tooltip" role="tooltip" className="compression-tooltip">{exportBlockedReason}</span>}
        </span>
      </div>
  </>;
  return <div className="app" onBlurCapture={()=>{fieldEdit.current=undefined;}} onKeyDown={e=>{if(e.key==='Enter'&&e.target instanceof HTMLInputElement&&e.target.hasAttribute('data-undo-field')){e.preventDefault();e.target.blur();}}} onMouseDownCapture={e=>{const target=e.target;focusClick.current=target instanceof HTMLInputElement&&['text','number'].includes(target.type)&&document.activeElement!==target?target:null;}} onMouseUpCapture={e=>{if(focusClick.current===e.target){e.preventDefault();focusClick.current.select();}focusClick.current=null;}} onFocusCapture={e=>{const input=e.target;if(input instanceof HTMLInputElement&&['text','number'].includes(input.type))input.select();}} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();if(!document.querySelector('dialog[open]'))void openFiles(e.dataTransfer.files);}}>
    {!cad&&!compareOpen&&<span className="cad-defs" aria-hidden="true" dangerouslySetInnerHTML={{__html:cadDefs}}/>}
    <header className={cad?'header cad-head':'header'}>
      {cad?<CadHeader mode={mode} onChange={setMode} disabled={busy} undoDisabled={locked||!history.current.length} redoDisabled={locked||!future.current.length} saveDisabled={locked||invalidSettings||!!polygon}/>:<><div className="brand-block"><a className="brand" aria-label="Nest Studio" href={import.meta.env.BASE_URL}>Nest <span>Studio</span></a></div>
      <ModeSwitch mode={mode} onChange={setMode} disabled={busy}/></>}
      <div className="header-primary project-bar" hidden={!isSheet}><details className="project-menu" ref={projectMenu}><summary aria-label={`项目「${doc.name}」`}>{doc.name}{cad&&"　–　Nest Studio"}<span aria-hidden="true"> ▾</span></summary><div>
        <button disabled={locked} onClick={()=>{projectMenu.current!.open=false;setProjectName('未命名项目');setNameDialog('new');}}><CadIcon name="new" size={17}/>新建项目</button>
        <button disabled={locked} onClick={()=>{projectMenu.current!.open=false;projectInput.current?.click();}}><CadIcon name="open" size={17}/>打开项目</button>
        <button disabled={locked} onClick={()=>{projectMenu.current!.open=false;setExamples(true);}}><CadIcon name="folder" size={17}/>打开示例</button>
        {cad&&<button disabled={locked} onClick={()=>{projectMenu.current!.open=false;void openBlades();}}><CadIcon name="sheets" size={17}/>风机叶片示例</button>}
        <button disabled={locked} onClick={()=>{projectMenu.current!.open=false;setProjectName(doc.name);setNameDialog('rename');}}><CadIcon name="draw" size={17}/>重命名项目</button>
        {!cad&&<button onClick={()=>{projectMenu.current!.open=false;sheetPrint.open();}}>
          <CadIcon name="print" size={17}/>打印预览</button>}
        <button onClick={()=>{
          const menu=projectMenu.current!;
          menu.open=false;
          menu.querySelector('summary')?.focus();
          setInfo('preferences');
        }}><CadIcon name="saw" size={17}/>偏好设置</button>
      </div></details><button title="下载 ZIP 压缩包，内含可编辑的项目、命令行输入文件及已通过校验的 SVG 和 DXF 图纸（如有）。再次导入即可继续编辑。" onClick={()=>void exportProject()} disabled={locked||invalidSettings||!!polygon}>导出项目</button><small className="project-status" data-save-state={browserSaveState} aria-live="polite" title={recoveryError||(invalidSettings?'请修正无效数值后再保存。':polygon?.length?'请完成或取消多边形绘制后再保存。':'此浏览器会在本机自动保存当前项目。切换项目之前，可导出 ZIP 保留副本。')}><span aria-hidden="true">{browserSaveState==='saved'?'✓':browserSaveState==='error'||browserSaveState==='unsaved'?'!':'◷'}</span>{browserSaveLabel}</small></div>
      <nav>
        {!cad&&isSheet&&<button className="mobile-settings" aria-expanded={panel} aria-controls="parts-settings" onClick={()=>setPanel(!panel)}>零件与设置</button>}
        {hasNative&&<NativeJobs locked={locked} open={value=>{
          setMode(value.mode);
          if(value.mode==='2d')requestProject({document:value.document,result:value.result,saved:false});
          else setRestore(value);
        }}/>}
        {window.location.protocol==='https:'&&window.location.hostname.endsWith('.github.io')&&
          <a className="cad-download" href="https://github.com/kangjiam/nest-studio-cad/archive/refs/heads/main.zip" target="_blank" rel="noopener noreferrer"
            aria-label="下载源码 ZIP" title="下载 GitHub 源码 ZIP，完整解压后双击启动，首次运行需联网">
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
              <path d="M10 2v10M6 8l4 4 4-4M3 12v4a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-4"/>
            </svg><span>下载源码 ZIP</span>
          </a>}
        <button className="theme-toggle" title="切换浅色或深色模式" aria-label="切换浅色或深色模式" onClick={()=>setTheme(theme==='dark'||theme==='system'&&matchMedia('(prefers-color-scheme: dark)').matches?'light':'dark')}><svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7"><circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16Z" fill="currentColor" stroke="none"/></svg></button>
      </nav>
      <input ref={input} hidden type="file" multiple accept=".json,.svg,.dxf" onChange={e=>{if(e.target.files)void openFiles(e.target.files,'shapes');e.target.value='';}}/>
      <input ref={projectInput} hidden type="file" accept=".zip,.sparrow-project.json,.json" onChange={e=>{if(e.target.files)void openFiles(e.target.files,'project');e.target.value='';}}/>
      {solver.state==='Running'&&<span className="background-hint">请保持此标签页可见，以获得最佳排样性能</span>}
    </header>
    {/* Keep the editor mounted so mode changes preserve the project, camera and history. */}
    <div className={cad?"sheet-workspace cad-page":"sheet-workspace"} hidden={!isSheet}>
    {(error||solver.error)&&<div className="error-banner" role="alert">{errorText(error||solver.error)}</div>}
    {recoveryError&&<div className="error-banner" role="alert">{recoveryError}</div>}
    {!cad&&sheetPrint.view&&<CompactSheetPrint view={sheetPrint.view} doc={doc} result={result} unit={unit} length={length} running={running}/>}
    {cad?<SheetCad report={sheetPrint.view} key={projectKey} active={isSheet} doc={doc} unit={unit} length={length} result={result} locked={locked}
      running={running} drawing={!!polygon} canEdit={!locked&&!polygon&&!!selectedCopies.length} selected={selected}
      filter={partFilter} onFilter={setPartFilter}
      material={<>{materialWidth}{clearance}</>} algorithm={<>{algorithmPicker}{limit}</>}
      advanced={<>{options}<details><summary>材料说明</summary>{gapHint}<small>支持 SVG、DXF 及实例 JSON。</small></details></>}
      warnings={<>{widthWarn}{gapWarn}</>} selection={editSelection} canvas={drawing} parts={partsList}
      status={status} metrics={metrics} previous={previous} output={output}
      buttons={<>
        <CadButton icon="play" className="cad-start" disabled={locked||invalidSettings||!doc.parts.some(part=>part.quantity>0)||!!polygon} onClick={()=>void run()}>{result?'重新排样':'开始排样'}</CadButton>
        <CadButton icon="stop" aria-label={running?'停止':'停止排样'} disabled={!running} onClick={solver.stop}>停止</CadButton>
        {solver.canSkip&&(solver.state==='Initializing'||solver.state==='Running'&&solver.phase==='Exploration')&&<button className="cad-skip" title="跳至压缩阶段" aria-label="跳至压缩阶段" disabled={solver.state!=='Running'||solver.skipping||!solver.result}  onClick={solver.skipToCompression}><svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M3 5v14l9-7zM12 5v14l9-7z"/></svg></button>}
        <CadButton icon="compare" className="compare-launch" title={compareButton.props.title} disabled={compareButton.props.disabled} onClick={compare}>一键对比</CadButton>
      </>}
      commands={{
        print:sheetPrint.open,
        file:()=>{projectMenu.current?.querySelector('summary')?.click();},
        new:()=>{if(!locked){setProjectName('未命名项目');setNameDialog('new');}},
        open:()=>{if(!locked)projectInput.current?.click();},
        save:()=>{if(!locked&&!invalidSettings&&!polygon)void exportProject();},
        undo:()=>restore(),redo:()=>restore(true),help:()=>setInfo('help'),preferences:()=>setInfo('preferences'),
        library:()=>setLibrary(true),draw:()=>setShape('rectangle'),sketch:openSketch,import:()=>input.current?.click(),
        examples:()=>setExamples(true),rotate:rotateSelection,copy:copySelection,remove:removeSelection,
      }}/> : <>
    <main className="main-workspace">
      <aside id="parts-settings" className={`sidebar ${panel?'open':''}`}>
        <div className="panel-title"><h2>零件 <span>{doc.parts.reduce((n,p)=>n+p.quantity,0)}</span></h2><button onClick={()=>setInfo('help')}>帮助</button></div>
      {partsList}
        <div className="add-shape"><button disabled={locked} onClick={()=>setShape('rectangle')}>绘制零件</button><button disabled={locked||!!polygon} onClick={openSketch}>自由绘制</button><button disabled={locked} onClick={()=>input.current?.click()}>导入零件</button><button disabled={locked} onClick={()=>setLibrary(true)}>零件库</button></div>
        <p className="import-formats">支持 SVG、DXF 及实例 JSON。</p>
        <div className="row-actions history"><button disabled={locked||!history.current.length} onClick={()=>restore()}>撤销</button><button disabled={locked||!future.current.length} onClick={()=>restore(true)}>重做</button></div>
        <section className="settings"><h2>材料与排样      {previous}
</h2>
          <div className="algorithm-field">{!narrow&&algorithmPicker}</div>
      {materialWidth}

      {widthWarn}

      {clearance}

      {gapHint}

      {gapWarn}

      {limit}

      {options}
        </section>
      </aside>
      {drawing}
      {editSelection}
    </main>
    <footer className="statusbar"><div className="mobile-algorithm">{narrow&&algorithmPicker}{narrow&&compareButton}</div><div className="run-controls"><span id="compression-tooltip" role="tooltip" className="compression-tooltip"><strong>跳至压缩阶段</strong>结束探索，进一步缩短当前最佳方案的用料长度。</span>{running?<><button className="run-button" onClick={solver.stop}>停止</button>{solver.canSkip&&(solver.state==='Initializing'||solver.state==='Running'&&solver.phase==='Exploration')&&<button className="run-button skip-compression" aria-label="跳至压缩阶段" disabled={solver.state!=='Running'||solver.skipping||!solver.result} aria-describedby="compression-tooltip" onClick={solver.skipToCompression}><svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M3 5v14l9-7zM12 5v14l9-7z"/></svg></button>}</>:<button className="run-button" disabled={locked||invalidSettings||!doc.parts.some(part=>part.quantity>0)||!!polygon} onClick={()=>void run()}>{result?'重新排样':'开始排样'}</button>}{!narrow&&!running&&compareButton}</div>
      {status}

      {metrics}

      {output}


    </footer>
    </>}
    </div>
    <LinearWorkspace incoming={incomingProject?.mode==='1d'?incomingProject:undefined} active={mode==='1d'} running={running}/>
    <LoadingWorkspace incoming={incomingProject?.mode==='3d'?incomingProject:undefined} active={mode==='3d'} running={running}/>
    {sketch&&<SketchEditor mode="2d" onClose={()=>setSketch(false)} onAdd={addSketch}/>}
    {sheetFormat&&createPortal(<CadVersionDialog format={sheetFormat} busy={busy} error={sheetError}
      onCancel={closeSheetExport} onConfirm={year=>void exportLayout(sheetFormat,year)}/>,document.body)}
    {batch&&<Comparison key={batchId} batch={batch} open={compareOpen} screen={compareScreen} unit={unit} onClose={()=>setCompareOpen(false)}
      onRepeat={compare} onApply={applyComparison}/>}
    {files&&<Modal kind="review" title="检查导入内容" locked={busy} onClose={()=>{setFiles(undefined);setReview(undefined);setError('');}}><p>{files.map(f=>f.name).join('、')}</p><p className="muted">{fileIntent==='project'?'项目文件可恢复完整的排样任务，图纸文件可作为零件添加。':'导入 SVG、DXF 或实例 JSON 可添加零件。打开已保存的项目可恢复完整的排样任务。'}</p>
      {!review?.replace&&<><label>每个图纸单位对应<select value={scale} disabled={busy} onChange={e=>{setScale(Number(e.target.value));setPreviewStale(true);}}><option value="1">1 mm</option><option value="25.4">1 英寸（25.4 mm）</option></select></label><p className="muted">优先采用 SVG 的实际尺寸和可识别的 DXF 单位。实例 JSON 和未标明单位的图纸按所选比例导入。</p></>}
      {files.some(f=>!f.text.trimStart().startsWith('{'))&&<><label>最大曲线偏差（{unit}）<input type="number" min={0.000001/factor} max={100/factor} step="any" value={inputLength(tolerance)} disabled={busy} onChange={e=>{setTolerance(e.target.valueAsNumber*factor);setPreviewStale(true);}}/></label>{files.some(f=>!['<','{'].includes(f.text.trimStart()[0]))&&<label>内部轮廓<select value={enclosed} disabled={busy} onChange={e=>{const value=e.target.value as 'holes'|'parts';setEnclosed(value);setPreviewStale(true);}}><option value="holes">视为孔</option><option value="parts">视为独立零件</option></select></label>}</>}
      {availableLayers.length>0&&<fieldset><legend>DXF 图层</legend>{availableLayers.map(layer=><label className="checkbox" key={layer}><input type="checkbox" disabled={busy} checked={(layers??defaultDXFLayers(availableLayers)).includes(layer)} onChange={e=>{setLayers(e.target.checked?[...(layers??defaultDXFLayers(availableLayers)),layer]:(layers??defaultDXFLayers(availableLayers)).filter(l=>l!==layer));setPreviewStale(true);}}/>{layer}</label>)}</fieldset>}
      {error&&<p role="alert" className="field-error">{error}</p>}
      {review&&<>{previewStale&&<p role="status">设置已更改，请更新预览。</p>}<p>{review.document.parts.length} 种零件 · {review.document.parts.reduce((n,p)=>n+p.quantity,0)} 件 · {review.document.parts.reduce((n,p)=>n+p.holes.length,0)} 个孔</p><p>材料幅宽 {length(review.document.settings.materialWidthMm)} {unit}</p><div className="import-parts" aria-label="导入的零件">{review.document.parts.map((p,i)=>{const b=bounds(p.outer);return <div key={p.id}><svg aria-hidden="true" viewBox={`${b[0]-1} ${-b[3]-1} ${b[2]-b[0]+2} ${b[3]-b[1]+2}`}><path d={pathData([p.outer,...p.holes])} transform="scale(1 -1)" fillRule="evenodd" fill={colors[i%colors.length]}/></svg><span>{partLabel(p)}<small>{length(b[2]-b[0])} × {length(b[3]-b[1])} {unit} · {p.quantity} 件{p.holes.length?` · ${p.holes.length} 个孔`:''}</small></span></div>;})}</div><ul>{review.warnings.map((w,i)=><li key={i}>{w}</li>)}</ul>{review.replace?<p>这是已保存的项目，导入后将恢复项目名称、材料设置、零件和已校验的排样结果。</p>:openingSparrowProject?<p>打开后将恢复项目名称、材料幅宽和零件。</p>:<p>零件将添加到「{doc.name}」，项目名称和材料设置保持不变。</p>}</>}
      {!!review?.issues?.length&&<><p className="field-error">以下轮廓无法导入</p><ul>{review.issues.map((issue,i)=><li key={i}>{issue}</li>)}</ul><label className="checkbox"><input type="checkbox" checked={excludeIssues} onChange={e=>setExcludeIssues(e.target.checked)}/>排除上述无效轮廓</label></>}
      {review&&!review.replace&&!openingSparrowProject&&files.length===1&&review.document.parts.length>0&&review.document.parts.every(part=>part.source.format==='sparrow')&&<button disabled={busy||previewStale||!!review.issues?.length&&!excludeIssues} onClick={()=>void accept(true)}>作为新项目打开</button>}
      <div className="modal-actions"><button disabled={busy} onClick={()=>{setFiles(undefined);setReview(undefined);setError('');}}>取消</button>{review&&!previewStale?<button disabled={busy||!review.replace&&!review.document.parts.length||!!review.issues?.length&&!excludeIssues} className="primary" onClick={()=>void accept()}>{review.replace||openingSparrowProject?'打开项目':`添加 ${review.document.parts.length} 种零件到项目`}</button>:<button disabled={busy} className="primary" onClick={()=>void preview()}>{busy?'正在检查…':review?'更新预览':'预览导入'}</button>}</div>
    </Modal>}
    {shape&&<Modal kind="geometry" title="添加零件" locked={busy} onClose={()=>setShape(undefined)}><form onSubmit={e=>{e.preventDefault();if(busy)return;if(shape==='polygon'){cancelDefaultExample();setShape(undefined);setPolygon([]);}else void addShape(shape);}}><label>形状<select value={shape} onChange={e=>setShape(e.target.value as typeof shape)} disabled={busy}><option value="rectangle">矩形</option><option value="circle">圆形</option><option value="polygon">绘制多边形</option></select></label>
      {shape!=='polygon'&&<label>{`${shape==='circle'?'直径':'宽度'}（${unit}）`}<input type="number" min={0.000001/factor} max={100000/factor} step="any" value={inputLength(shapeWidth)} onChange={e=>setShapeWidth(e.target.valueAsNumber*factor)} disabled={busy}/></label>}
      {shape==='rectangle'&&<label>高度（{unit}）<input type="number" min={0.000001/factor} max={100000/factor} step="any" value={inputLength(shapeHeight)} onChange={e=>setShapeHeight(e.target.valueAsNumber*factor)} disabled={busy}/></label>}
      {shape==='polygon'&&<p>在画布上依次点击各个顶点。按 Enter 闭合多边形，按 Esc 取消绘制。添加前会自动校验轮廓。</p>}{error&&<p role="alert" className="field-error">{error}</p>}
      <div className="modal-actions"><button type="button" disabled={busy||!!polygon} onClick={openSketch}>自由绘制</button><button type="button" disabled={busy} onClick={()=>setShape(undefined)}>取消</button><button disabled={busy} className="primary">{shape==='polygon'?'开始绘制':'添加零件'}</button></div></form>
    </Modal>}
    {examples&&<ExamplePicker onClose={()=>setExamples(false)} onChoose={async(next,nest)=>{const document=await prepareDocument(next,[],true);setExamples(false);requestProject({document,nest});}}/>}
    {library&&<ShapeLibrary unit={unit} selectedParts={doc.parts.filter(p=>selected.includes(p.id))} onClose={()=>setLibrary(false)} onAdd={async parts=>{setBusy(true);try{await addParts(parts);}finally{setBusy(false);}}}/>}
    {nameDialog&&<Modal kind={nameDialog} title={nameDialog==='new'?'新建项目':'重命名项目'} onClose={()=>setNameDialog(undefined)}><form onSubmit={e=>{e.preventDefault();const name=projectName.trim();if(!name)return;if(nameDialog==='new')requestProject({document:emptyProject(name),saved:true});else if(name!==doc.name)commit({...doc,name},false);setNameDialog(undefined);}}><label>项目名称<input autoFocus onFocus={e=>e.currentTarget.select()} required maxLength={200} value={projectName} onChange={e=>setProjectName(e.target.value)}/></label><div className="modal-actions"><button type="button" onClick={()=>setNameDialog(undefined)}>取消</button><button className="primary" disabled={!projectName.trim()}>{nameDialog==='new'?'创建项目':'重命名'}</button></div></form></Modal>}
    {pendingProject&&<Modal kind="switch" title="切换项目前要保存副本吗？" locked={busy} onClose={()=>setPendingProject(undefined)}><p>打开「<strong>{pendingProject.document.name}</strong>」将替换此浏览器中的「<strong>{doc.name}</strong>」。</p><p className="muted">下载「<strong>{doc.name}</strong>」的项目文件即可保留副本，稍后可重新打开。</p>{polygon&&<p>导出前请先完成或取消多边形绘制，也可以放弃当前更改并切换项目。</p>}{error&&<p role="alert" className="field-error">{error}</p>}<div className="project-switch-actions"><button className="primary" disabled={busy||invalidSettings||!!polygon} onClick={async()=>{if(await exportProject())switchProject(pendingProject);}}>下载并切换</button><button className="discard-project" disabled={busy} onClick={()=>switchProject(pendingProject)}>放弃更改并切换</button><button className="text-button" disabled={busy} onClick={()=>setPendingProject(undefined)}>取消</button></div></Modal>}
    {info&&<Modal kind={info} title={info==='diagnostics'?'遇到问题了？':info==='preferences'?'偏好设置':'快捷键与文件格式'} onClose={()=>setInfo(undefined)}>
      {info==='diagnostics'?<><p>可在 GitHub 上提交问题，描述实际情况和预期结果，并附上已下载的 sparrow-studio-diagnostics.zip 诊断文件。</p><p>诊断文件包含项目中的零件和设置。请确认可以公开这些内容后再上传。</p></>:info==='preferences'?<>
        <label>显示单位<select value={unit} onChange={e=>setUnit(e.target.value as DisplayUnit)}><option value="mm">毫米</option><option value="in">英寸</option></select></label>
        <label>外观<select value={theme} onChange={e=>setTheme(e.target.value as typeof theme)}><option value="system">跟随系统</option><option value="light">浅色</option><option value="dark">深色</option></select></label>
        <button onClick={diagnostics}><CadIcon name="export" size={17}/>下载诊断文件</button>
        <details className="software-notes">
          <summary>软件说明</summary>
          <p>在浏览器中按零件的实际轮廓排样，减少材料消耗。适用于服装裁剪、数控铣削、激光切割和木工加工等场景。你可以导入 SVG 或 DXF 零件，再将排样方案导出到切割软件。</p>
          <p>原生版 sparrow 的运行速度约为浏览器演示版的两倍。</p>
          <p>默认算法 sparrow 由 Jeroen Gardeyn 开发，用于在材料幅宽固定时排列不规则零件，尽量缩短用料长度。</p>
          <p>文件和几何数据保留在本机，无需注册账号，也不使用云端文件存储。原版网站使用 Cloudflare Web Analytics 统计访问量和性能，不使用 Cookie，也不会向分析服务发送项目名称、零件或上传的文件。</p>
        </details>
        <a href="./legal/index.html" target="_blank" rel="noreferrer">开源许可与组件说明 ↗</a>
        <a href="#about-nesting" onClick={()=>{(document.getElementById('about-nesting') as HTMLDetailsElement).open=true;setInfo(undefined);}}>二维排样使用指南</a>
      </>:<><h2>准备阶段快捷键</h2><p><kbd>R</kbd> 切换到下一个允许的方向，自由旋转时每次转动 90°。<kbd>⌘/Ctrl+D</kbd> 复制选中的零件。<kbd>Backspace</kbd> 删除选中的副本。数量为零的零件仍会保留在零件列表中。<kbd>+</kbd> 或 <kbd>=</kbd> 增加数量，<kbd>−</kbd> 或 <kbd>_</kbd> 减少数量。</p><p>焦点位于画布或其他不可编辑的控件上时，快捷键才生效。每个项目最多可放置 500 件零件。</p><p>支持实例 JSON，以及 SVG 中的闭合路径、矩形、圆、椭圆、多边形和文件内引用。导入前请先在其他软件中将文字转为轮廓。导入时会解析样式、变换和重复图形。不同路径会成为独立零件，同一路径中的子路径可形成孔。暂不支持裁剪、蒙版、滤镜和外部引用。</p><p>ASCII DXF 支持由直线、圆弧、圆、椭圆、多段线及权重为正的 1 至 3 次样条曲线构成的闭合轮廓。导入时会展开经过变换的块和重复插入的块。预览时可选择图层，并排除列出的未闭合或无效轮廓。暂不支持二进制 DXF、填充、尺寸标注、文字和三维实体。</p><p>导入时会保留孔，但暂不支持在孔内排样。间距指零件之间的空隙，不含割缝补偿。</p></>}
      {(info==='preferences'||info==='diagnostics')&&<a href="./legal/index.html" target="_blank" rel="noreferrer">开源许可与组件说明 ↗</a>}
      <div className="modal-actions"><button onClick={()=>setInfo(undefined)}>关闭</button></div></Modal>}
  </div>;
}
