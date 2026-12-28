import type {Document as Sheet, Result} from './model';
import type {Algorithm} from './algorithms';
import type {Batch, Row as SheetRow} from './comparison/model';
import type {Draft as LinearDraft} from './linear/model';
import type {LinearPlan} from './linear/solver';
import type {Draft as LoadDraft} from './loading/model';
import type {LoadPlan} from './loading/solver';
import type {Contest, Entry, Method, Row as LoadRow} from './loading/compare/contest';

// Only the loopback server inserts this capability. The published site never
// probes localhost, sends jobs to a remote server or requests a local token.
const session=typeof document==='undefined'?'':document.querySelector<HTMLMetaElement>('meta[name="nest-native"]')?.content??'';
export const hasNative=!!session && typeof window!=='undefined' && window.location.hostname==='127.0.0.1';
let preferred=true;
if(hasNative)try{preferred=sessionStorage.getItem('nest.computation')!=='browser';}catch{/* private browsing */}
export const nativeEnabled=()=>hasNative&&preferred;
export function chooseNative(value:boolean){
  preferred=value;
  try{sessionStorage.setItem('nest.computation',value?'native':'browser');}catch{/* current tab only */}
}
type Request=
  | {kind:'linear';draft:LinearDraft}
  | {kind:'load';draft:LoadDraft;action:'run'|'repack'|'local';plan?:LoadPlan;box?:number}
  | {kind:'load-compare';draft:LoadDraft;initial:LoadPlan;seconds:number}
  | {kind:'sheet'|'sheet-compare';doc:Sheet;revision:number;seconds:number;seed:string;threads?:number};
export type Summary={
  id:string; title:string; kind:Request['kind']; created:number; seconds:number|null;
  rev:number; state:'queued'|'running'|'complete'|'failed'|'stopped'; available:number; total:number;
};
export type Engine={
  engine:Algorithm|Method|'linear'|'load'; state:'starting'|'running'|'complete'|'limit'|'failed'|'stopped';
  revision?:string; version:number; elapsed:number; reason?:string; progress?:unknown;
  phase?:string; workers?:number; entry?:Entry; result?:Result; output?:{plan:LoadPlan|LinearPlan};
};
type Snapshot=Omit<Summary,'total'|'available'>&{started?:number; rows:Engine[]};
export type Task=Snapshot&{request:Request};
export const active=(job:{state:string})=>job.state==='running'||job.state==='queued';
export const changed=()=>window.dispatchEvent(new Event('nest-jobs-changed'));

async function api<T>(path:string,body?:object):Promise<T>{
  if(!hasNative)throw Error('本机后台未启用。');
  const r=await fetch('/_nest/jobs'+path,{
    method:body?'POST':'GET',cache:'no-store',redirect:'error',mode:'same-origin',
    headers:{'X-Nest-Session':session,'Content-Type':'application/json'},
    body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(15000)
  });
  if(!r.ok){
    const detail=await r.json().catch(()=>({}));
    throw Error(detail.error??(r.status===403?'本机服务已重启，请刷新后查看任务。':'本机计算服务未响应，请检查启动状态。'));
  }
  return r.status===204?null as T:await r.json();
}
export const listTasks=()=>api<Summary[]>('');
export const getTask=(id:string)=>api<Task>('/'+id+'?full=1');
export async function taskAction(id:string,action:'stop'|'delete'){
  await api<void>('/'+id+'/'+action,{});
  changed();
}
export function message(e:unknown){
  return e instanceof Error&&e.name==='Error'?e.message:'本机服务连接中断，重新启动服务后可在“本机任务”中查看已保存的结果。';
}
const seconds=(s:Snapshot)=>s.started?Math.max(0,(Date.now()-s.started)/1000):0;

// A page is an observer. Navigation or a closed tab never submits a stop
// request. The user can explicitly stop a run from the editor or the job list.
function watch(request:Request,receive:(s:Snapshot)=>void,fail:(reason:string)=>void){
  let id='',closed=false,stopping=false,done=false,rev=0,errors=0;
  let timer:number|undefined,last:Snapshot|undefined;
  const fault=(e:unknown)=>{if(!closed){done=true;fail(message(e));changed();}};
  const cancel=()=>taskAction(id,'stop').catch(fault);
  async function tick(){
    try{
      if(!id){
        id=(await api<{id:string}>('',request)).id;
        changed();
        if(stopping)void cancel();
        if(closed)return;
      }
      const current=await api<Snapshot|null>('/'+id+'?rev='+rev);
      if(closed)return;
      errors=0;
      if(current){rev=current.rev;last=current;}
      if(last){
        done=!active(last);
        receive(last);
        if(done){changed();return;}
      }
      if(!closed)timer=window.setTimeout(tick,document.hidden?1000:180);
    }catch(e){
      if(!closed&&id&&++errors<4){timer=window.setTimeout(tick,1000);return;}
      fault(e);
    }
  }
  // Avoid a duplicate launch when React verifies effect cleanup in development.
  timer=window.setTimeout(tick,0);
  function stop(){
    if(stopping||done)return;
    stopping=true;
    if(id)void cancel();
  }
  function close(){closed=true;window.clearTimeout(timer);}
  function skip(){if(id&&!done)void api<void>('/'+id+'/compress',{}).catch(fault);}
  return {close,stop,skip};
}

type Screen='sheet'|'sheet-compare'|'linear'|'load';
type Start={type:'start';document:Sheet;runId:number;documentRevision:number;seed:string;threads?:number};
// Only emulate the three Worker operations used by the editor, so its existing
// rendering, validation, cancellation, printing and export paths stay intact.
export function localWorker(screen:Screen,draft?:LinearDraft|LoadDraft):Worker{
  let watchJob:ReturnType<typeof watch>|undefined;
  let received=false,version=-1,sequence=0,phase='',ready=false;
  const opened=performance.now();
  function send(data:unknown){port.onmessage?.call(port,new MessageEvent('message',{data}));}
  function fault(reason:string){
    received=true;
    port.onerror?.call(port,new ErrorEvent('error',{message:reason,cancelable:true}));
  }
  function start(data:Start&{batch:Batch;action:'run'|'repack'|'local';plan?:LoadPlan;box?:number}){
    const request:Request=screen==='sheet'?{
      kind:screen,doc:data.document,revision:data.documentRevision,seed:data.seed,threads:data.threads,
      seconds:data.document.settings.timeLimitSeconds??30
    }:screen==='sheet-compare'?{kind:screen,...data.batch}:
      screen==='linear'?{kind:screen,draft:draft as LinearDraft}:
      {kind:screen,draft:draft as LoadDraft,action:data.action,plan:data.plan,box:data.box};
    const ids={runId:data.runId,documentRevision:data.documentRevision};
    watchJob=watch(request,task=>{
      received=!active(task);
      if(screen==='sheet-compare'){
        if(task.rev!==version){
          version=task.rev;
          const rows:SheetRow[]=task.rows.map(r=>({
            engine:r.engine as Algorithm,status:r.state==='starting'?'waiting':r.state,
            result:r.result,reason:r.reason,elapsed:r.elapsed
          }));
          send({type:'started',rows});
        }
        if(received)send({type:'done',cancelled:task.state==='stopped'});
        else send({type:'time',elapsed:seconds(task)});
        return;
      }
      const r=task.rows[0];
      if(screen==='sheet'){
        if(!ready&&r.revision&&r.state!=='starting'){
          ready=true;
          send({...ids,type:'local-ready',revision:r.revision,initializationMs:performance.now()-opened});
        }
        if(r.phase&&r.phase!==phase){
          phase=r.phase;
          send({...ids,type:'phase',phase,workers:r.workers,initializationMs:0});
        }
        if(r.result&&r.version!==version){
          version=r.version;
          send({...ids,type:'checked',elapsedMs:r.result.elapsedSeconds*1000,sequence:++sequence,report:'本机后台',result:r.result});
        }
        if(received)send(r.result?{...ids,type:'finished'}:{...ids,type:'error',message:r.reason??'本机排样已停止。'});
      }else if(received)send(r.output??{error:r.reason??'本机任务已停止。'});
      else if(r.progress&&version!==r.version){version=r.version;send({progress:r.progress});}
    },fault);
  }
  const port={
    onmessage:null,onerror:null,
    postMessage(value:Parameters<typeof start>[0]|{type:'cancel'|'stop'|'skip'}){
      if(value?.type==='skip'){watchJob?.skip();return;}
      if(value?.type==='cancel'||value?.type==='stop'){watchJob?.stop();return;}
      start(value as Parameters<typeof start>[0]);
    },
    terminate(){if(!received)watchJob?.stop();watchJob?.close();}
  } as unknown as Worker;
  return port;
}

export function localContest(batch:Contest,draft:LoadDraft,notify:(rows:LoadRow[])=>void){
  return watch({kind:'load-compare',draft,initial:batch.initial,seconds:batch.seconds},s=>{
    notify(s.rows.map(r=>({
      id:r.engine as Method,entry:r.entry,reason:r.reason,
      elapsed:1000*(r.state==='running'?seconds(s):r.elapsed),
      status:r.state==='limit'?'timeout':r.state==='failed'?'error':r.state
    })));
  },reason=>notify((['nest','box','boxstacks','laff','ebafit','brkga'] as Method[])
    .map(id=>({id,elapsed:0,reason,status:'error'}))));
}
