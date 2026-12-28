import type {Document,Result,Validation} from '../model';

// One independent verifier per stream. Allow at most one in-flight outline
// check per engine, always preferring the shortest unverified candidate next.
export function liveVerifier(doc:Document, publish:(result:Result)=>void,
  create=()=>new Worker(new URL('./verify.worker.ts',import.meta.url),{type:'module'})) {
  let worker:Worker|undefined,checking:Result|undefined;
  let pending:Result[]=[],best=Infinity,previous=-Infinity;
  let wake:ReturnType<typeof setTimeout>|undefined,watchdog:ReturnType<typeof setTimeout>|undefined;
  let sealed=false,closed=false,error='';
  let resolve!:(problem:string)=>void;
  const finished=new Promise<string>(done=>{resolve=done;});

  function dispose(problem='') {
    if(closed)return;
    closed=true;
    clearTimeout(wake);clearTimeout(watchdog);
    worker?.terminate();
    checking=undefined;pending=[];
    resolve(problem);
  }
  function pump() {
    if(closed||checking||wake!==undefined)return;
    if(!pending.length) {
      if(sealed)dispose(error);
      return;
    }
    // Coalesce rapid improvements while the solver runs. On completion drain
    // any remaining better candidates immediately, even after the time limit.
    const delay=150-(performance.now()-previous);
    if(!sealed&&delay>0){
      wake=setTimeout(()=>{wake=undefined;pump();},Math.ceil(delay));
      return;
    }
    try {
      if(!worker) {
        worker=create();
        worker.onerror=e=>{e.preventDefault();dispose(e.message||'无法启动几何校验。');};
        worker.onmessage=({data}:MessageEvent<Validation>)=>{
          if(closed||!checking)return;
          clearTimeout(watchdog);
          const result=checking;
          checking=undefined;
          if(data.status==='passed') {
            best=result.usedLengthMm;
            pending=pending.filter(candidate=>candidate.usedLengthMm<best);
            publish({...result,validation:data});
          } else {
            error='未通过几何校验。'+(data.errors[0]||'请检查零件与材料设置。');
          }
          pump();
        };
        worker.postMessage({doc});
      }
      const shortest=pending.reduce((i,r,j)=>r.usedLengthMm<pending[i].usedLengthMm?j:i,0);
      checking=pending.splice(shortest,1)[0];
      previous=performance.now();
      watchdog=setTimeout(()=>dispose('几何校验超时，请简化零件后重试。'),60000);
      worker.postMessage({result:checking});
    } catch(e){dispose(e instanceof Error?e.message:String(e));}
  }

  return {
    offer(candidate:Result) {
      if(closed||sealed||!Number.isFinite(candidate.usedLengthMm)||candidate.usedLengthMm<=0
        ||candidate.usedLengthMm>=best)return;
      pending.push(candidate);
      pump();
    },
    finish() {
      sealed=true;
      clearTimeout(wake);wake=undefined;
      pump();
      return finished;
    },
    cancel:()=>dispose(),
  };
}
