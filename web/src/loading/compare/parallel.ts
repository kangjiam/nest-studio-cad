import js from '../../../../engines/packingsolver/packingsolver.js?url';
import wasm from '../../../../engines/packingsolver/packingsolver.wasm?url';
import {clock,initialRows,methods,running,type Contest,type Message,type Method,type Request,type Row} from './contest';

type Listener=(snapshot:Row[])=>void;
const post=(w:Worker,message:Request)=>w.postMessage(message);

// Each entry owns a worker and the same immutable job. Wait for the two
// local WASM instances before releasing all ready workers at one instant.
export function compare(batch:Contest,notify:Listener){
  const workers=new Map<Method,Worker>();
  const ready=new Set<Method>();
  let rows=initialRows(),start=0,closed=false,timer:number|undefined;
  const budget=batch.seconds*1000;
  function end(id:Method){
    workers.get(id)?.terminate();workers.delete(id);
  }
  function close(){
    closed=true;clearInterval(timer);
    for(const id of workers.keys())end(id);
  }
  function update(){
    if(closed)return;
    notify(rows);
    if(!rows.some(running))close();
  }
  function fault(id:Method,reason:string){
    end(id);rows=rows.map(r=>r.id===id?{...r,status:'error',reason}:r);
  }
  function begin(){
    if(start||closed||!workers.size||[...workers.keys()].some(id=>!ready.has(id)))return;
    start=clock()+35;
    rows=rows.map(r=>workers.has(r.id)?{...r,status:'running'}:r);
    for(const [id,w] of workers){
      try{post(w,{action:'start',start});}catch{fault(id,'此算法未能启动。');}
    }
  }
  const runtime={js:new URL(js,document.baseURI).href,wasm:new URL(wasm,document.baseURI).href};
  for(const {id} of methods){
    try{
      const w=new Worker(new URL('./compare.worker.ts',import.meta.url),{type:'module',name:'load-'+id});
      workers.set(id,w);
      w.onerror=e=>{
        e.preventDefault();
        if(closed||!workers.has(id))return;
        fault(id,'计算线程异常，请重新对比。');begin();update();
      };
      w.onmessage=({data}:MessageEvent<Message>)=>{
        if(closed||!workers.has(id))return;
        switch(data.type){
          case 'ready':ready.add(id);begin();break;
          case 'better':
            if(data.elapsed>budget+1)return;
            rows=rows.map(r=>r.id===id?{...r,entry:data.entry,elapsed:Math.max(r.elapsed,data.elapsed)}:r);
            break;
          case 'end':
            end(id);
            rows=rows.map(r=>r.id===id?{...r,status:data.status,elapsed:Math.min(data.elapsed,budget),reason:data.reason}:r);
            begin();break;
        }
        update();
      };
      post(w,{action:'init',id,contest:batch,runtime:id==='box'||id==='boxstacks'?runtime:undefined});
    }catch{fault(id,'无法创建计算线程。');}
  }
  const opened=clock();
  function stop(cancelled=true){
    if(closed)return;
    const elapsed=start?Math.min(budget,Math.max(0,clock()-start)):0;
    rows=rows.map(r=>running(r)?{...r,elapsed,status:cancelled?'stopped':'timeout'}:r);
    close();notify(rows);
  }
  timer=window.setInterval(()=>{
    if(closed)return;
    if(!start){
      if(clock()-opened<90000)return;
      for(const id of workers.keys())if(!ready.has(id))fault(id,'加载超时，请重新对比。');
      begin();
    }
    const elapsed=Math.max(0,clock()-start);
    // Hard stop also catches synchronous algorithms and an unresponsive
    // native session. Only pre-deadline candidates are ever admitted.
    if(start&&elapsed>budget+100){stop(false);return;}
    if(start)rows=rows.map(r=>r.status==='running'?{...r,elapsed:Math.min(elapsed,budget)}:r);
    update();
  },90);
  update();
  return {stop,close};
}
