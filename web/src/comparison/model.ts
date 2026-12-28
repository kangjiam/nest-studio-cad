import {algorithms, type Algorithm} from '../algorithms';
import type {Document, Result, Settings} from '../model';
import {netArea} from '../geometry/validate';

export const order=Object.keys(algorithms) as Algorithm[];
export const defaultSeconds=30;
export type Batch={doc:Document;revision:number;threads?:number;seconds:NonNullable<Settings['timeLimitSeconds']>;seed:string};
export type Status='waiting'|'running'|'checking'|'complete'|'limit'|'failed'|'stopped'|'cancelled'|'skipped';
export type Row={engine:Algorithm;status:Status;elapsed:number;result?:Result;reason?:string};
export type Update={type:'started';rows:Row[]}|{type:'time';elapsed:number}|
  {type:'row';row:Row}|{type:'done';error?:string;cancelled:boolean};
export function makeBatch(doc:Document,revision:number,threads?:number):Batch {
  return {doc:structuredClone(doc),revision,threads,seconds:doc.settings.timeLimitSeconds??defaultSeconds,seed:'42'};
}
export function job(batch:Batch,engine:Algorithm):Document {
  return {...batch.doc,settings:{...batch.doc.settings,algorithm:engine,timeLimitSeconds:batch.seconds}};
}
export function initialRows():Row[] {
  return order.map(engine=>({engine,status:'waiting',elapsed:0}));
}
export const eligible=(row:Row):row is Row & {result:Result}=>
  (row.status==='complete'||row.status==='limit'||row.status==='stopped') && row.result?.validation.status==='passed';
export const visibleLayout=(row:Row):row is Row & {result:Result}=>
  eligible(row)||((row.status==='running'||row.status==='checking')&&row.result?.validation.status==='passed');
export const areaOf=(doc:Document)=>doc.parts.reduce((total,p)=>total+netArea(p)*p.quantity,0);
export const efficiency=(area:number,width:number,result:Result)=>100*area/(width*result.usedLengthMm);
export function rankRows(rows:Row[]) {
  return rows.filter(eligible).sort((a,b)=>a.result.usedLengthMm-b.result.usedLengthMm);
}
export function rankOf(row:Row,ranked:ReturnType<typeof rankRows>) {
  return eligible(row)?1+ranked.filter(r=>r.result.usedLengthMm<row.result.usedLengthMm-1e-6).length:0;
}

