import {normalizeDocument} from '../geometry/normalize';
import {newPartId,type Document,type Result} from '../model';
import type {Identity,LocalMessage,LocalStart,SolverMessage} from '../workers/protocol';
import {candidateResult} from '../workers/candidateResult';
import {liveVerifier} from './live';
import {initialRows,job,type Batch,type Row,type Update} from './model';

type Message=LocalMessage|SolverMessage|(Identity & {type:'unverified';result:Result});
const send=(message:Update)=>self.postMessage(message);
const reason=(error:unknown)=>error instanceof Error?error.message:String(error);
const control=new AbortController();
const {signal}=control;
let started=false;

// Each engine owns a separate WASM pool or in-browser worker.
async function release(worker:Worker,native:boolean) {
  if(native) {
    await new Promise<void>(resolve=>{
      const timer=setTimeout(resolve,600);
      worker.onmessage=({data})=>{
        if(data.type==='disposed'){clearTimeout(timer);resolve();}
      };
      worker.postMessage({type:'stop',acknowledge:true});
    });
    worker.terminate();
  } else {
    worker.terminate();
  }
}

type Outcome='complete'|'limit'|'cancelled';
function search(worker:Worker,start:LocalStart,t0:number,limit:number,offer:(result:Result)=>void) {
  return new Promise<Outcome>((resolve,reject)=>{
    let closed=false;
    const end=(status:Outcome,error?:string)=>{
      if(closed)return;
      closed=true;
      clearTimeout(timer);
      signal.removeEventListener('abort',cancel);
      worker.onmessage=null;
      if(error)reject(Error(error));else resolve(status);
    };
    const cancel=()=>end('cancelled');
    const timer=setTimeout(()=>end('limit'),Math.ceil(limit-(performance.now()-t0)));
    signal.addEventListener('abort',cancel);
    worker.onerror=e=>{e.preventDefault();end('complete',e.message||'无法启动排样引擎。');};
    worker.onmessage=({data}:MessageEvent<Message>)=>{
      const elapsed=performance.now()-t0;
      if(elapsed>=limit)return end('limit');
      if(data.runId!==start.runId||data.documentRevision!==start.documentRevision)return;
      if(data.type==='error')return end('complete',data.message);
      if(data.type==='finished')return end('complete');
      if(data.type!=='candidate'&&data.type!=='unverified')return;
      try {
        const result=data.type==='candidate'?candidateResult(start.document,data,start.seed):data.result;
        result.elapsedSeconds=elapsed/1000;
        offer(result);
      } catch(e){end('complete',reason(e));}
    };
    try {worker.postMessage({type:'go'});} catch(e){end('complete',reason(e));}
  });
}

type Loaded={worker:Worker;start:LocalStart;native:boolean;row:Row};
async function initialize(batch:Batch,row:Row,runId:number):Promise<Loaded|undefined> {
  const doc:Document=job(batch,row.engine),token=newPartId(),native=row.engine==='sparrow';
  const start:LocalStart={type:'start',runId,documentRevision:batch.revision,document:doc,
    threads:batch.threads,seed:batch.seed,comparison:true,token};
  let own:Worker|undefined;
  try{
    const worker=native?new Worker(new URL('../workers/solver.worker.ts',import.meta.url),{type:'module'})
      :new Worker(new URL('../workers/local.worker.ts',import.meta.url),{type:'module'});
    own=worker;
    await new Promise<void>((resolve,reject)=>{
      const close=(message?:string)=>{
        clearTimeout(timer);
        signal.removeEventListener('abort',stop);
        worker.onmessage=null;
        worker.onerror=null;
        if(message)reject(Error(message));else resolve();
      };
      const stop=()=>close('已停止');
      const timer=setTimeout(()=>close('首次加载引擎超时，请检查网络后重试。'),90000);
      signal.addEventListener('abort',stop,{once:true});
      worker.onerror=e=>{e.preventDefault();close(e.message||'引擎未能启动。');};
      worker.onmessage=({data}:MessageEvent<Message>)=>{
        if(data.type==='ready'||data.type==='local-ready')close();
        else if(data.type==='error')close(data.message);
      };
      try{worker.postMessage(start);}catch(e){close(reason(e));}
    });
    return {worker,start,native,row};
  }catch(e){
    if(own)await release(own,native);
    row.status=signal.aborted?'cancelled':'failed';
    if(!signal.aborted)row.reason=reason(e);
    return undefined;
  }
}

async function runEngine(batch:Batch,{worker,start,native,row}:Loaded,t0:number) {
  const doc=start.document;
  const elapsed=()=>Math.min(batch.seconds,(performance.now()-t0)/1000);
  const update=()=>send({type:'row',row});
  const verifier=liveVerifier(doc,result=>{
    if(signal.aborted)return;
    if(row.status==='running')row.elapsed=elapsed();
    row.result=result;
    update();
  });
  signal.addEventListener('abort',verifier.cancel);
  try {
    let status:Outcome;
    try {
      status=await search(worker,start,t0,batch.seconds*1000,verifier.offer);
    } finally {
      row.elapsed=elapsed();
      if(!signal.aborted) {
        row.status='checking';
        update();
      }
      await release(worker,native);
    }
    const rejection=await verifier.finish();
    if(!signal.aborted&&!row.result)
      throw Error(rejection||'时限内没有完整排样，请增加时限或检查材料宽度和旋转角度。');
    row.status=status;
  } catch(e) {
    row.status='failed';
    row.reason=reason(e);
    delete row.result;
  } finally {
    verifier.cancel();
    signal.removeEventListener('abort',verifier.cancel);
  }
  if(signal.aborted){
    row.status=row.result?'stopped':'cancelled';
    delete row.reason;
  }
  update();
}

async function compare(batch:Batch) {
  batch.doc=normalizeDocument(batch.doc);
  const rows=initialRows();
  // Load all runtimes first so a slow first download cannot consume the
  // comparison budget. Each worker waits for one explicit start signal.
  const initialized=await Promise.all(rows.map((row,i)=>initialize(batch,row,i+1)));
  const ready=initialized.filter((x):x is Loaded=>!!x);
  if(signal.aborted){
    await Promise.all(ready.map(x=>release(x.worker,x.native)));
    return;
  }
  for(const {row} of ready)row.status='running';
  const t0=performance.now();
  send({type:'started',rows});
  const clock=setInterval(()=>send({type:'time',elapsed:Math.min(batch.seconds,(performance.now()-t0)/1000)}),200);
  try {
    await Promise.all(ready.map(slot=>runEngine(batch,slot,t0)));
  } finally {clearInterval(clock);}
}
self.onmessage=({data}:MessageEvent<{type:'start';batch:Batch}|{type:'cancel'}>)=>{
  if(data.type==='cancel'){control.abort();return;}
  if(started)return;
  started=true;
  void compare(data.batch).then(()=>send({type:'done',cancelled:signal.aborted}),
    e=>send({type:'done',cancelled:signal.aborted,error:reason(e)})).finally(()=>self.close());
};
