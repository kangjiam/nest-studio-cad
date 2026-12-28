import {clock,trial,type Contest,type Entry,type Message,type Method,type Request} from './contest';
import {laff} from './laff';
import {ebafit} from './ebafit';
import {brkga} from './brkga';
import {rearrange} from '../repack';
import {packingSolver,type Solve} from './packingSolver';
import bridge from './ps-bridge.js?raw';

const send=(message:Message)=>self.postMessage(message);
let asset:string,child:Worker|undefined,solve:Solve|undefined;
let id:Method,batch:Contest,start=0,lastSent=-Infinity;
let pending:Message|undefined,flushing:number|undefined;
const elapsed=()=>start?Math.max(0,clock()-start):0;

function flush(){
  clearTimeout(flushing);flushing=undefined;
  if(pending){send(pending);pending=undefined;lastSent=clock();}
}
function offer(entry:Entry){
  pending={type:'better',entry,elapsed:elapsed()};
  const wait=85-(clock()-lastSent);
  if(wait<=0)flush();
  else if(flushing===undefined)flushing=setTimeout(flush,wait);
}
function finish(status:'complete'|'timeout'|'error',reason?:string){
  flush();
  child?.terminate();child=undefined;
  if(asset)URL.revokeObjectURL(asset);
  send({type:'end',status,elapsed:elapsed(),reason});
}
async function prepare(runtime:{js:string;wasm:string}){
  if(!self.crossOriginIsolated||typeof SharedArrayBuffer==='undefined')
    throw Error('此算法需要共享内存，请用新版浏览器直接打开本站并刷新。');
  // Use absolute local asset paths, including in the WASM pthreads.
  asset=URL.createObjectURL(new Blob(['const runtime=',JSON.stringify(runtime),';\n',bridge],{type:'text/javascript'}));
  const w=child=new Worker(asset,{name:'packing-'+id});
  await new Promise<void>((ready,reject)=>{
    w.onmessage=e=>e.data.kind==='ready'?ready():reject(Error('无法加载本地 PackingSolver 模块。'));
    w.onerror=e=>{e.preventDefault();reject(Error('无法加载本地 PackingSolver 模块。'));};
  });
  solve=(mode,instance,seconds,receive)=>new Promise<void>((resolve,reject)=>{
    w.onerror=e=>{e.preventDefault();reject(Error('PackingSolver 运行异常。'));};
    w.onmessage=({data})=>{
      if(data.kind==='done')resolve();
      if(data.kind==='error'){console.warn(mode,data.reason);reject(Error('求解器未能处理这组装载参数。'));}
      if(data.kind==='candidate'){
        try{receive(data.csv);}catch(e){reject(e);}
      }
    };
    w.postMessage({mode,instance,seconds});
  });
}

async function run(){
  const t=trial(batch,start+batch.seconds*1000,offer);
  if(!t.initial.unplaced.some(Boolean))t.offer(t.initial);
  else if(id==='nest'){
    const result=rearrange(t.input,t.initial.bins.length?t.initial:undefined,undefined,p=>{
      if(p.bins.every(b=>b.length))t.offer(p);
    });
    t.offer(result.plan);
  }else if(id==='laff')laff(t);
  else if(id==='ebafit')ebafit(t);
  else if(id==='brkga')brkga(t);
  else await packingSolver(t,id,solve!)();
  finish(t.stopped()?'timeout':'complete');
}

self.onmessage=async({data}:MessageEvent<Request>)=>{
  if(data.action==='init'){
    id=data.id;batch=data.contest;
    try{
      if(data.runtime)await prepare(data.runtime);
      send({type:'ready'});
    }catch(e){finish('error',(e as Error).message);}
    return;
  }
  start=data.start;
  setTimeout(()=>run().catch(e=>{
    console.warn(id,e);
    finish('error','本轮计算中断，请调整参数或重新对比。');
  }),Math.max(0,start-clock()));
};
