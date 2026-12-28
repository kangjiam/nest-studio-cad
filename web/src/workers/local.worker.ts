
import {algorithms,localRequest} from '../algorithms';
import {validate} from '../geometry/validate';
import type {Placement,Result} from '../model';
import type {LocalMessage,LocalStart} from './protocol';
import {engineMessage} from './engineMessages';
import {prepareSheet} from '../browser/engines';
import {revisions} from '../browser/revisions';

// A worker belongs to one calculation. No geometry is posted to a server.
async function run(input:LocalStart){
  const {runId,documentRevision,document:doc,seed}=input;
  const ids={runId,documentRevision};
  const send=(message:LocalMessage)=>self.postMessage(message);
  const engine=doc.settings.algorithm;
  if(!engine||engine==='sparrow')throw Error('未选择可用的排样算法。');
  const revision=revisions[engine]+'+'+engine;
  const name=algorithms[engine],opened=performance.now();
  const parts=doc.parts.filter(p=>p.quantity>0);
  const req=localRequest(doc,seed);
  const {materialWidthMm,clearanceMm:gap}=req.settings;
  if(!(materialWidthMm>2*gap&&gap>=0))throw Error('材料幅宽必须大于两侧留边之和。');
  const count=parts.reduce((a,b)=>a+b.quantity,0);
  if(!count||count>500||parts.some(p=>!Number.isInteger(p.quantity)||p.outer.length<3||p.outer.length>5000)
      ||parts.reduce((a,p)=>a+p.quantity*p.outer.length,0)>100000)throw Error('请检查零件数量或简化轮廓，最多允许 500 件、100,000 个顶点。');
  const job={engine,seed,comparison:!!input.comparison,
    settings:{...req.settings,materialWidthMm:materialWidthMm-2*gap,timeLimitSeconds:req.settings.timeLimitSeconds??30},
    parts:req.parts.map((p,i)=>({...p,id:String(i),holes:[]}))};
  let sequence=0,found=false,lastError='';
  const searchSheet=await prepareSheet(engine);
  send({...ids,type:'local-ready',revision,initializationMs:performance.now()-opened});
  if(input.comparison){
    await new Promise<void>(resolve=>{
      self.onmessage=({data})=>{if(data.type==='go')resolve();};
    });
  }
  const t0=performance.now();
  await searchSheet(job,update=>{
    const elapsedMs=performance.now()-t0;
    const placements:Placement[]=update.placements.map((p:Placement)=>{
      if(!/^(0|[1-9][0-9]*)$/.test(p.partId)||!parts[Number(p.partId)])throw Error('求解器返回了未知零件。');
      return {...p,partId:parts[Number(p.partId)].id,xMm:p.xMm+gap,yMm:p.yMm+gap};
    });
    const result:Result={documentRevision,seed,solverRevision:revision,elapsedSeconds:elapsedMs/1000,
      placements,usedLengthMm:update.usedLengthMm+2*gap,
      validation:{status:'pending',overlapAreaMm2:null,maxBoundaryViolationMm:null,minClearanceMm:null,errors:[]}};
    sequence++;
    // The comparison has its own verifier and common deadline.
    if(input.comparison){found=true;self.postMessage({...ids,type:'unverified',result});return;}
    result.validation=validate(doc,result);
    if(result.validation.status!=='passed'){
      lastError='排样方案未通过校验。'+result.validation.errors[0];
      send({...ids,type:'rejected',sequence,elapsedMs,errors:result.validation.errors,lengthMm:result.usedLengthMm});
      return;
    }
    found=true;
    send({...ids,type:'checked',sequence,elapsedMs,report:name,result});
  });
  if(!found)throw Error(lastError||'时限内没有找到完整排样方案，请增加时限或检查材料和旋转设置。');
  send({...ids,type:'finished'});
}
self.onmessage=({data}:MessageEvent<LocalStart>)=>{
  void run(data).catch(e=>{
    const engine=data.document.settings.algorithm!;
    self.postMessage({type:'error',runId:data.runId,documentRevision:data.documentRevision,
      message:algorithms[engine]+' · '+engineMessage(e,data.document.parts)});
  }).finally(()=>self.close());
};
