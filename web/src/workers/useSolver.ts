import {nativeEnabled,localWorker} from '../nativeClient';
import {candidateResult} from './candidateResult';
export {candidateResult} from './candidateResult';
import type { SolverBinary } from '../wasm';
import { useEffect, useRef, useState } from 'react';
import { SOLVER_REVISION, newPartId, type Document, type Result } from '../model';
import { algorithms } from '../algorithms';
import type { Candidate, Checked, GeometryReply, LocalMessage, SolverMessage } from './protocol';
import type {LiveGeometry} from '../geometry/live';

export type RunState='Ready'|'Initializing'|'Running'|'Complete'|'Stopped'|'Error';
export type Timing={phase?:string;sequence:number;elapsedMs:number;lengthMm:number;validation?:string;validationMs?:number;errors?:string[]};
// Cumulative milliseconds since Nest was requested, including preparation and worker loading.
type StartupTiming={preparedMs:number;solverReadyMs?:number;firstCandidateMs?:number;firstValidMs?:number;firstPreviewMs?:number;firstResultRenderedMs?:number};
export type Diagnostics={runDocument?:Document;attempts?:(Extract<SolverMessage,{type:"run-input"}> & {configuration?:string})[];logs?:string[];droppedLogs?:number;phases?:{phase:string;elapsedMs:number}[];compressionRequestedMs?:number;solverRevision:string;seed:string;buildMode:string;solverBinary?:SolverBinary;initializationMs?:number;startup?:StartupTiming;stopReason?:string;history:Timing[];liveSnapshots?:number;liveErrors:{sequence:number;message:string}[]};
export type LiveFrame=LiveGeometry & {sequence:number;result:Result;report:string};
type Run={id:number;revision:number;doc:Document;seed:string;requestedAt:number;solver?:Worker;preview:Worker;
  token?:string;latest?:Candidate|Checked;previewActive?:{candidate:Candidate|Checked;result:Result};frame?:LiveFrame;previewSequence:number;previewError?:string;
  best?:Result;ended?:'Complete'|'Stopped'|'Error';startedAt?:number;watchdog:ReturnType<typeof setTimeout>;
  diagnostics:Diagnostics};
function disposeSolver(r:Run) {
  if(!r.solver) return;
  if(r.token) {
    r.solver.terminate();
  } else r.solver.postMessage({type:'stop'});
  r.solver=undefined;
}
export function phaseImprovements(history:Timing[],lengthMm:number) {
  const valid=history.filter(entry=>entry.validation==='passed'),first=valid[0];
  if(!first)return undefined;
  const exploration=valid.filter(entry=>entry.phase!=='Compression');
  if(!exploration.length)return undefined;
  const explored=Math.min(...exploration.map(entry=>entry.lengthMm));
  return {explore:(1-explored/first.lengthMm)*100,compress:Math.max(0,(1-lengthMm/explored)*100)};
}
export function useSolver() {
  const [state,setState]=useState<RunState>('Ready'),[result,setResult]=useState<Result>(),[elapsed,setElapsed]=useState(0),[error,setError]=useState('');
  const [phase,setPhase]=useState<string>(),[skipping,setSkipping]=useState(false),[canSkip,setCanSkip]=useState(false);
  const [live,setLive]=useState<LiveFrame>(),[liveError,setLiveError]=useState('');
  const [workers,setWorkers]=useState<{actual:number;requested?:number;reason?:string}>();
  const run=useRef<Run|undefined>(undefined),serial=useRef(0);
  const diagnostics=useRef<Diagnostics|undefined>(undefined);
  useEffect(()=>{
    const r=run.current;
    // Record the React commit containing a new run's result, not a previous run's retained frame.
    if(r?.diagnostics.startup && ((result && result===r.best) || (live && live===r.frame)))
      r.diagnostics.startup.firstResultRenderedMs??=performance.now()-r.requestedAt;
  },[result,live]);
  function clear() {
    const r=run.current;
    if(r) {disposeSolver(r);r.preview.terminate();clearTimeout(r.watchdog);}
    run.current=undefined;setPhase(undefined);setSkipping(false);setCanSkip(false);
  }
  useEffect(()=>{
    const timer=setInterval(()=>{
      const r=run.current;
      if(r) {
        setResult(r.best);setLive(r.frame);setLiveError(r.previewError??'');
        if(r.startedAt && !r.ended) setElapsed((performance.now()-r.startedAt)/1000);
        // Render the latest snapshot at most 10 times/second. Keep one in flight;
        // preview work cannot accumulate while the solver keeps searching.
        if(r.latest&&!r.previewActive&&!r.previewError&&r.latest.sequence>r.previewSequence) {
          const candidate=r.latest,result=candidate.type==='checked'?candidate.result:candidateResult(r.doc,candidate,r.seed);
          r.previewActive={candidate,result};r.previewSequence=candidate.sequence;
          r.preview.postMessage({type:'live-preview',sequence:candidate.sequence,runId:r.id,documentRevision:r.revision,document:r.doc,result});
        }
      }
    },100);
    return ()=>{clearInterval(timer);clear();};
  },[]);
  function end(reason:'Complete'|'Stopped'|'Error',message?:string) {
    const r=run.current;if(!r) return;
    disposeSolver(r);clearTimeout(r.watchdog);r.ended=reason;
    r.diagnostics.stopReason=message ?? reason;
    if(message) setError(message);
    if(r.startedAt) setElapsed((performance.now()-r.startedAt)/1000);
    setResult(r.best);setState(reason);
    if(!r.best&&reason==='Complete'){setState('Error');setError('求解结束，未找到可行的排样方案。请下载诊断文件并检查输入。');}
  }
  function start(doc:Document,revision:number,threads?:number,requestedAt=performance.now()) {
    const startup:StartupTiming={preparedMs:performance.now()-requestedAt};
    clear();setWorkers(undefined);setResult(undefined);setLive(undefined);setLiveError('');setError('');setElapsed(0);setState('Initializing');
    const id=++serial.current,seed=crypto.getRandomValues(new BigUint64Array(1))[0].toString();
    const algorithm=doc.settings.algorithm??'sparrow';
    const native=nativeEnabled();
    setCanSkip(false);setPhase(undefined);setSkipping(false);
    const token=!native&&algorithm==='sparrow'?undefined:newPartId();
    const solver=native?localWorker('sheet'):token ? new Worker(new URL('./local.worker.ts',import.meta.url),{type:'module'})
      : new Worker(new URL('./solver.worker.ts',import.meta.url),{type:'module'});
    const preview=new Worker(new URL('./geometry.worker.ts',import.meta.url),{type:'module'});
    const r:Run={id,revision,doc,seed,requestedAt,solver,token,preview,previewSequence:0,watchdog:setTimeout(()=>end('Stopped','排样引擎加载超时，请检查网络后重试。'),native?4_000_000:90_000),
      diagnostics:{runDocument:doc,solverRevision:token?algorithm:SOLVER_REVISION,seed,buildMode:'Initializing',startup,history:[],liveSnapshots:0,liveErrors:[]}};
    run.current=r;diagnostics.current=r.diagnostics;
    preview.onmessage=({data}:MessageEvent<GeometryReply>)=>{
      if(run.current!==r||data.runId!==r.id||data.documentRevision!==r.revision)return;
      if(data.type==='error'){r.previewError=data.message;r.previewActive=undefined;preview.terminate();return;}
      if(data.type!=='live-frame'||!r.previewActive||data.sequence!==r.previewActive.candidate.sequence)return;
      startup.firstPreviewMs??=performance.now()-requestedAt;
      if(data.geometry.errors.length) {
        r.diagnostics.liveErrors.push(...data.geometry.errors.map(message=>({sequence:data.sequence,message})));
        // ponytail: retain the last 100 live clip failures; diagnostics stay bounded during long searches.
        if(r.diagnostics.liveErrors.length>100)r.diagnostics.liveErrors.splice(0,r.diagnostics.liveErrors.length-100);
      }
      r.frame={...data.geometry,sequence:data.sequence,result:r.previewActive.result,report:r.previewActive.candidate.report};r.previewActive=undefined;
    };
    preview.onerror=e=>{if(run.current===r){r.previewError=e.message;r.previewActive=undefined;preview.terminate();}};
    solver.onmessage=({data}:MessageEvent<SolverMessage|LocalMessage>)=>{
      if(run.current!==r || !r.solver || data.runId!==r.id || data.documentRevision!==r.revision) return;
      switch(data.type) {
        case 'local-ready':
          clearTimeout(r.watchdog);
          r.startedAt=performance.now();
          startup.solverReadyMs=r.startedAt-requestedAt;
          r.diagnostics.solverRevision=data.revision;
          r.diagnostics.initializationMs=data.initializationMs;
          r.diagnostics.buildMode=(native?'本机后台 · ':'Web · ')+algorithms[algorithm];
          r.diagnostics.phases=[{phase:algorithms[algorithm],elapsedMs:0}];
          if(native){setCanSkip(algorithm==='sparrow');setWorkers({actual:threads??Math.min(navigator.hardwareConcurrency||1,3),requested:threads});}
          setState('Running');break;
        case 'rejected':
          r.diagnostics.history.push({sequence:data.sequence,phase:algorithms[algorithm],elapsedMs:data.elapsedMs,
            lengthMm:data.lengthMm,validation:'failed',errors:data.errors});
          break;
        case 'checked':
          if(!token || data.result.validation.status!=='passed'||data.result.solverRevision!==r.diagnostics.solverRevision)break;
          startup.firstCandidateMs??=performance.now()-requestedAt;
          startup.firstValidMs??=startup.firstCandidateMs;
          r.latest=data;r.diagnostics.liveSnapshots!++;
          r.diagnostics.history.push({phase:algorithms[algorithm],sequence:data.sequence,elapsedMs:data.elapsedMs,
            lengthMm:data.result.usedLengthMm,validation:'passed'});
          if(!r.best||data.result.usedLengthMm<r.best.usedLengthMm)r.best=data.result;
          break;
        case 'run-input': (r.diagnostics.attempts??=[]).push(data);break;
        case 'configuration': {const attempt=r.diagnostics.attempts?.at(-1);if(attempt)attempt.configuration=data.configuration;break;}
        case 'solver-log': {
          const logs=r.diagnostics.logs??=[];
          logs.push(`${((data.timestamp-performance.timeOrigin-r.requestedAt)/1000).toFixed(3)}s ${data.line}`);
          // Keep the latest 10,000 messages during arbitrarily long runs.
          if(logs.length>10_000){logs.splice(0,1000);r.diagnostics.droppedLogs=(r.diagnostics.droppedLogs??0)+1000;}
          break;
        }
        case 'ready': setCanSkip(data.canSkip);startup.solverReadyMs??=performance.now()-requestedAt;setWorkers({actual:data.threads,requested:threads,reason:data.fallbackReason});r.diagnostics.solverBinary=data.solverBinary;r.diagnostics.buildMode=`${data.threads} solver thread${data.threads===1?'':'s'}, ${data.simd?'SIMD':'no SIMD'}${data.fallbackReason?`; serial fallback: ${data.fallbackReason}`:''}`; break;
        case 'phase':
          setPhase(data.phase);setSkipping(false);
          (r.diagnostics.phases??=[]).push({phase:data.phase,elapsedMs:r.startedAt?performance.now()-r.startedAt:0});
          setWorkers(previous=>previous?{...previous,actual:data.workers}:previous);
          // Sparrow's cooperative phase deadlines allow the current iteration to finish.
          if(!r.startedAt) {r.startedAt=performance.now();r.diagnostics.initializationMs=data.initializationMs;clearTimeout(r.watchdog);}
          setState('Running');break;
        case 'live':r.latest=data;r.diagnostics.liveSnapshots!++;break;
        case 'candidate':
          startup.firstCandidateMs??=performance.now()-requestedAt;
          r.latest=data;r.diagnostics.liveSnapshots!++;
          r.diagnostics.history.push({phase:r.diagnostics.phases?.at(-1)?.phase,sequence:data.sequence,elapsedMs:data.elapsedMs,lengthMm:data.solution.strip_width,validation:'passed'});
          if(!r.best||data.solution.strip_width<r.best.usedLengthMm){
            startup.firstValidMs??=performance.now()-requestedAt;
            r.best={...candidateResult(doc,data,seed),validation:{status:'passed',source:'solver',overlapAreaMm2:null,maxBoundaryViolationMm:null,minClearanceMm:null,errors:[]}};
          }
          break;
        case 'finished': end('Complete');break;
        case 'error': end('Error',data.message);break;
      }
    };
    solver.onerror=e=>{if(run.current===r && r.solver) end('Error',e.message||'无法加载后台线程，请刷新页面后重试。');};
    solver.postMessage({type:'start',runId:id,documentRevision:revision,document:doc,seed,threads,...(token?{token}:{})});
  }
  function invalidate() {clear();setWorkers(undefined);setResult(undefined);setLive(undefined);setLiveError('');setState('Ready');setError('');}
  function load(checked:Result) {
    clear();setWorkers(undefined);setLive(undefined);setLiveError('');setResult(checked);setElapsed(checked.elapsedSeconds);setState('Complete');setError('');
    diagnostics.current={solverRevision:checked.solverRevision,seed:checked.seed,buildMode:'Loaded project; result rechecked locally',stopReason:'Loaded project',history:[],liveErrors:[]};
  }
  function skipToCompression() {
    const r=run.current;
    if(!canSkip||!r?.solver||r.ended||phase!=='Exploration'||skipping||!r.best)return;
    setSkipping(true);r.diagnostics.compressionRequestedMs=r.startedAt?performance.now()-r.startedAt:0;
    r.solver.postMessage({type:'skip'});
  }
  return {phase,canSkip,skipping,skipToCompression,state,workers,result,live,liveError,elapsed,error,start,stop:()=>end('Stopped'),invalidate,load,diagnostics};
}
