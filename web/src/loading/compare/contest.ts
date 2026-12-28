import {blankPlan,checkLocks,lockedBins,pinned,unfilled} from '../manualPlan';
import {prismVolume} from '../prism';
import {outranks,planGrader,type LoadInput,type LoadPlan} from '../solver';
import {checkLoadPlan} from '../validate';

export const methods=[
  {id:'nest',name:'Nest Studio',short:'Nest Studio',detail:'按真实轮廓装载，结合全局重排。'},
  {id:'box',name:'PackingSolver Box',short:'Box',detail:'三维箱体自由放置，允许各货物指定的直角方向。'},
  {id:'boxstacks',name:'PackingSolver BoxStacks',short:'BoxStacks',detail:'同底面尺寸分垛，先选允许的底面，再尝试水平旋转。'},
  {id:'laff',name:'LAFF',short:'LAFF',detail:'优先用底面积大的货物定层，再填充层内空位。'},
  {id:'ebafit',name:'EB-AFIT',short:'EB-AFIT',detail:'试算不同层厚，沿每层已放货物的边缘填补空隙。'},
  {id:'brkga',name:'BRKGA',short:'BRKGA',detail:'用遗传算法同时搜索装入顺序和货物方向。'},
] as const;
export type Method=typeof methods[number]['id'];
export const title=(id:Method)=>methods.find(m=>m.id===id)!.name;
export type Contest={input:LoadInput;initial:LoadPlan;seconds:number};
export type Score=ReturnType<ReturnType<typeof planGrader>>;
export type Entry={plan:LoadPlan;score:Score};
export type Status='starting'|'running'|'complete'|'stopped'|'timeout'|'error';
export type Row={id:Method;status:Status;elapsed:number;entry?:Entry;reason?:string};
export type Message={type:'ready'}|{type:'better';entry:Entry;elapsed:number}|
  {type:'end';status:'complete'|'timeout'|'error';elapsed:number;reason?:string};
export type Request={action:'init';id:Method;contest:Contest;runtime?:{js:string;wasm:string}}|
  {action:'start';start:number};

export function contest(input:LoadInput,plan:LoadPlan|undefined,seconds:number):Contest{
  if(!Number.isInteger(seconds)||seconds<1||seconds>120)throw Error('对比时间须为 1 至 120 秒的整数。');
  let initial=blankPlan(input);
  // Existing unlocked placements are not passed to any competitor. If a
  // later box has a pinned item, preserve its number and keep earlier boxes
  // occupied with one existing floor item where necessary.
  if(plan&&pinned(plan)){
    checkLoadPlan(input,plan);
    const bins=lockedBins(plan).map((b,i)=>b.length?b:[plan.bins[i].find(p=>p.z===0)!]);
    initial=unfilled(input,bins);
    checkLocks(plan,initial);
  }
  checkLoadPlan(input,initial);
  return {input,initial,seconds};
}

export const initialRows=():Row[]=>methods.map(({id})=>({id,status:'starting',elapsed:0}));
export const running=(r:Row)=>r.status==='starting'||r.status==='running';
export const eligible=(r:Row):r is Row&{entry:Entry}=>!!r.entry?.score.count;
export function ranked(rows:Row[]){
  return rows.filter(eligible).sort((a,b)=>{
    const x=a.entry.score.rank,y=b.entry.score.rank;
    return outranks(x,y)?-1:outranks(y,x)?1:0;
  });
}
export function rank(row:Row,order:ReturnType<typeof ranked>){
  if(!eligible(row))return 0;
  return 1+order.filter(r=>outranks(r.entry.score.rank,row.entry.score.rank)).length;
}
export function utilization(input:LoadInput,score:Score){
  return score.bins?100*score.volume/(prismVolume(input.bin)*score.bins):0;
}
export const clock=()=>performance.timeOrigin+performance.now();

// No pictures are synthesized on the UI thread. Workers publish only an
// actual improvement that passes the workspace's full project validator.
export interface Trial extends Contest{
  deadline:number;
  remaining:()=>number;
  stopped:()=>boolean;
  offer:(plan:LoadPlan)=>boolean;
  grade:ReturnType<typeof planGrader>;
}
export function trial(batch:Contest,deadline:number,emit:(entry:Entry)=>void):Trial{
  const {input,initial}=batch;
  const grade=planGrader(input);
  let best:Score|undefined;
  const remaining=()=>deadline-clock();
  const stopped=()=>remaining()<=0;
  return {...batch,deadline,remaining,stopped,grade,offer(plan){
    if(stopped())return false;
    const score=grade(plan);
    if(best&&!outranks(score.rank,best.rank))return false;
    checkLocks(initial,plan);
    checkLoadPlan(input,plan);
    if(stopped())return false;
    best=score;
    emit({plan,score});
    return true;
  }};
}
