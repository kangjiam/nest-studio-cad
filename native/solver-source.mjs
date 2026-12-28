// Source of the small, offline JavaScript bundle loaded by the Python processes.
// The browser and desktop use the same geometry, orientation and validation rules.
import {solveLinear} from '../web/src/linear/solver.ts';
import {readInput as readLinear,checkPlan} from '../web/src/linear/model.ts';
import {readInput as readLoad} from '../web/src/loading/model.ts';
import {solveLoad} from '../web/src/loading/solver.ts';
import {rearrange,rearrangeBox} from '../web/src/loading/repack.ts';
import {checkLocks} from '../web/src/loading/manualPlan.ts';
import {checkLoadPlan} from '../web/src/loading/validate.ts';
import {clock,trial} from '../web/src/loading/compare/contest.ts';
import {laff} from '../web/src/loading/compare/laff.ts';
import {ebafit} from '../web/src/loading/compare/ebafit.ts';
import {brkga} from '../web/src/loading/compare/brkga.ts';
import {packingSolver} from '../web/src/loading/compare/packingSolver.ts';
import {normalizeDocument} from '../web/src/geometry/normalize.ts';
import {validate} from '../web/src/geometry/validate.ts';
import {instance,convert} from '../web/src/browser/packing-job.js';
import {geneticSteps} from '../web/src/browser/genetic.js';
import svg from '../web/src/browser/svg-core.js';
import deep from '../web/src/browser/deep-core.js';

const emit=(value)=>nativeEmit(JSON.stringify(value));
let request,engine,doc,parts,job,offset,best,started,revision,lastFailure='',lastProgress=0;
function prepare(raw,id,rev) {
  request=JSON.parse(raw);engine=id;revision=rev;
  if(request.kind==='linear')return JSON.stringify(readLinear(request.draft));
  if(request.kind==='load'||request.kind==='load-compare'){
    request.input=readLoad(request.draft);
    if(request.plan) checkLoadPlan(request.input,request.plan);
    if(request.initial) checkLoadPlan(request.input,request.initial);
    return '{}';
  }
  doc=normalizeDocument(request.doc);
  doc.settings.algorithm=engine;
  parts=doc.parts.filter(p=>p.quantity>0);
  const {materialWidthMm,clearanceMm:gap}=doc.settings;
  offset=engine==='sparrow'?0:gap;
  job={engine,seed:request.seed,comparison:request.kind==='sheet-compare',
    settings:{materialWidthMm:materialWidthMm-2*offset,clearanceMm:gap,timeLimitSeconds:request.seconds},
    parts:parts.map(({outer,quantity,rotations},i)=>({id:String(i),outer,quantity,rotations,holes:[]}))};
  if(engine==='packingsolver')job.packing=instance(job);
  return JSON.stringify(job);
}
function begin(){started=clock();best=Infinity;}
function offer(value){
  if(!value || value.usedLengthMm+2*offset>=best-1e-8)return;
  const placements=value.placements.map(p=>({
    ...p,partId:parts[Number(p.partId)].id,xMm:p.xMm+offset,yMm:p.yMm+offset
  }));
  const result={documentRevision:request.revision,seed:String(request.seed),solverRevision:revision,
    elapsedSeconds:Math.max(0,clock()-started)/1000,placements,usedLengthMm:value.usedLengthMm+2*offset};
  result.validation=validate(doc,result,undefined,doc.settings.clearanceMm);
  if(result.validation.status!=='passed'){lastFailure=result.validation.errors[0];return;}
  best=result.usedLengthMm;
  emit({result});
}
function accept(json){
  const input=JSON.parse(json);
  offer(engine==='packingsolver'?convert(job.parts,input):input);
}
function progress(value){
  if(clock()-lastProgress>120){lastProgress=clock();emit({progress:value});}
}
function load(){
  const {input,plan,action,box}=request;
  const output=action==='local'?rearrangeBox(input,plan,box,progress):
    action==='repack'?rearrange(input,plan,progress):{plan:solveLoad(input)};
  checkLoadPlan(input,output.plan);
  if(plan&&(action==='repack'||action==='local'))checkLocks(plan,output.plan);
  emit({output});
}
async function compare(){
  const t=trial(request,started+request.seconds*1000,entry=>emit({entry}));
  if(!t.initial.unplaced.some(Boolean))t.offer(t.initial);
  else if(engine==='nest'){
    const result=rearrange(t.input,t.initial.bins.length?t.initial:undefined,progress,p=>{
      if(p.bins.every(b=>b.length))t.offer(p);
    });
    t.offer(result.plan);
  }else if(engine==='laff')laff(t);
  else if(engine==='ebafit')ebafit(t);
  else if(engine==='brkga')brkga(t);
  else await packingSolver(t,engine,async(mode,subproblem,seconds,receive)=>{
    nativeBox(mode,JSON.stringify(subproblem),seconds);
    for(let data=nativeNext();data;data=nativeNext()){
      const answer=JSON.parse(data);
      if(answer.error)throw Error(answer.error);
      receive(answer.csv);
    }
  })();
}
function run(){
  if(request.kind==='linear'){
    const input=readLinear(request.draft);
    const plan=solveLinear(input);
    checkPlan(input,plan);
    emit({output:{plan}});
  }else if(request.kind==='load')load();
  else if(request.kind==='load-compare')return compare();
  else throw Error('Unknown job type');
}
let steps;
function advance(){
  if(!steps) steps=geneticSteps(job,engine==='svgnest'?svg:deep);
  const next=steps.next();
  if(next.done)return false;
  offer(next.value);return true;
}
function checkLinear(raw){
  try{checkPlan(readLinear(request.draft),JSON.parse(raw));return true;}catch{return false;}
}
Object.assign(globalThis,{advance,checkLinear,prepare,begin,accept,runNative:run,rejected:()=>lastFailure});
