import {outranks,planGrader,shelfPlanner,solveLoad,type LoadInput,type LoadPlan,type Run,type Rule} from './solver';
import {diagnose,probe} from './diagnosis';
import {directions} from './directions';
import {prismVolume} from './prism';
import {solvePrisms} from './prismSolver';
import {checkLoadPlan} from './validate';
import {checkLocks,lockedBins} from './manualPlan';

export type SearchProgress={attempts:number;count:number;preferred:number;bins:number;phase:string};
export type SearchResult={plan:LoadPlan;attempts:number;improved:boolean};
const rules:Rule[]=['layer','low','wall','tight','tile','row','plane','tower','high'];

// Each trial rearranges the whole order, including the contents of other
// containers. The incumbent is never mutated. The search fitness below is
// deliberately noisy, but the final comparison is strictly lexicographic.
export function rearrange(input:LoadInput,baseline?:LoadPlan,
  report?:(progress:SearchProgress)=>void,update?:(plan:LoadPlan)=>void):SearchResult{
  const {bin,items,goal}=input;
  const regular=baseline??solveLoad(input,update);
  checkLoadPlan(input,regular);
  update?.(regular);
  const volumes=items.map(prismVolume);
  const eligible=items.map((_,i)=>i).filter(i=>items[i].weight<=(bin.capacity??Infinity)&&directions(items[i],bin).length);
  const sum=(value:(id:number)=>number)=>eligible.reduce((n,i)=>n+items[i].quantity*value(i),0);
  const capacity=prismVolume(bin);
  const demand=sum(()=>1);
  const lower=Math.max(1,Math.ceil(sum(i=>volumes[i])/capacity-1e-10),
    Math.ceil(sum(i=>items[i].weight)/(bin.capacity??Infinity)));
  const anchors=lockedBins(regular);
  const quantities=items.map(p=>p.quantity);
  for(const load of anchors)for(const p of load)quantities[p.item]--;
  const movable=eligible.filter(i=>quantities[i]>0);
  const marked=movable.filter(i=>items[i].priority);
  const reserved=marked.length?marked:movable.filter(i=>regular.unplaced[i]>0);
  const first=reserved.concat(movable.filter(i=>!reserved.includes(i)));
  const hasShapes=eligible.some(i=>items[i].footprint);
  const trial=shelfPlanner(input,anchors);
  let best=regular,attempts=0,phase='调整装载顺序';
  const time=()=>performance.now();
  const started=time();
  let last=started;
  const grade=planGrader(input);
  let score=grade(regular);
  function progress(){
    last=time();
    report?.({attempts,count:score.count,preferred:score.preferred,bins:score.bins,phase});
  }
  function consider(plan:LoadPlan){
    attempts++;
    const g=grade(plan);
    if(!plan.bins.some(b=>!b.length)&&outranks(g.rank,score.rank)){
      if(anchors.length)checkLocks(regular,plan);
      checkLoadPlan(input,plan);
      best=plan;
      score=g;
      update?.(best);
    }
    if(time()-last>=110)progress();
    return g;
  }
  const result=()=>({plan:best,attempts,improved:best!==regular});
  const enough=()=>score.count===demand&&score.bins<=lower;
  progress();
  if(!demand||!movable.length)return result();
  // A fresh ordinary run matters when the user has just re-prioritized a
  // saved plan. It also keeps all contour-aware strategies in contention.
  if(baseline&&!anchors.length)consider(solveLoad(input));
  function fillOpen(){
    const until=time()+300;
    for(const i of first){
      while(best.unplaced[i]&&time()<until){
        const {shapes,feasible,canOpen}=diagnose(input,best,i);
        const {seat}=probe(input,best,i,shapes,feasible,16000,until);
        if(!seat&&!canOpen)break;
        const bins=best.bins.slice(),unplaced=best.unplaced.slice();
        if(seat)bins[seat.bin]=[...bins[seat.bin],seat.placement];
        else bins.push([{...shapes[0],item:i,x:0,y:0,z:0}]);
        unplaced[i]--;
        consider({bins,unplaced});
        if(best.bins!==bins)break;
      }
    }
  }
  if(!enough())fillOpen();
  const order=(ids:number[],rule:Rule):Run[]=>ids.map(id=>({id,quantity:quantities[id],rule}));
  const bySize=movable.slice().sort((i,j)=>volumes[j]-volumes[i]);
  const orders=[first,bySize,bySize.slice().reverse(),movable.slice().reverse(),
    movable.slice().sort((i,j)=>Number(!!items[j].priority)-Number(!!items[i].priority)||
      Number(!!items[j].footprint)-Number(!!items[i].footprint)||volumes[j]-volumes[i])];
  for(const ids of orders)for(const rule of rules){
    consider(trial(order(ids,rule)));
    if(time()-started>6000)return result();
  }
  if(enough())return result();

  // Preserve a difficult item at floor level in one population. In other
  // populations let every batch move, even the first, so a marked load may
  // use an ordinary load as its supporting platform.
  let state=432138;
  const random=()=>((state=(Math.imul(1664525,state)+1013904223)>>>0)/4294967296);
  const pick=(n:number)=>Math.floor(random()*n);
  type Candidate={fitness:number;runs:Run[]};
  const pool:Candidate[]=[];
  const iterations=Math.min(18000,Math.max(160,Math.floor(1100000/demand)),
    Math.max(200,demand*demand*75));
  const maxBatches=Math.max(anchors.length?15:16,first.length*2);
  function mutate(parent:Run[],fixed:number){
    const runs=parent.map(r=>({...r}));
    const edits=1+pick(5);
    for(let j=0;j<edits;j++){
      const a=fixed+pick(runs.length-fixed),b=fixed+pick(runs.length-fixed);
      const row=runs[a],op=pick(6);
      if(op===0&&row.quantity>1&&runs.length<maxBatches){
        const quantity=1+pick(row.quantity-1);
        row.quantity-=quantity;
        runs.splice(b,0,{id:row.id,quantity,rule:rules[pick(rules.length)]});
      }else if(op===1){
        const other=runs.findIndex((r,x)=>x!==a&&r.id===row.id);
        if(other>=fixed){runs[other].quantity+=row.quantity;runs.splice(a,1);}
      }else if(op===2||op===3)runs.splice(b,0,...runs.splice(a,1));
      else row.rule=rules[pick(rules.length)];
    }
    return runs;
  }
  phase=bin.limit===1?'分批调整本箱货物':'分批穿插与跨箱重排';
  progress();
  // Each restart seeds a different item order. The jitter only diversifies
  // parents, never deciding which result is applied.
  const epochs=first.length>1&&(reserved.length||anchors.length)?Math.min(7,Math.floor(iterations/1800)):0;
  let initial=order(first,'layer');
  for(let i=0;i<iterations&&!enough()&&time()-started<5500;i++){
    const epoch=Math.floor(i/1000),reset=i%1000===0;
    const fixed=epoch<epochs&&!anchors.length?1:0;
    if(reset&&epoch>=epochs)initial=order(orders[(epoch-epochs)%orders.length],rules[epoch%rules.length]);
    const parent=reset||!pool.length||random()<.07?initial:pool[Math.floor(random()**3*pool.length)].runs;
    const runs=mutate(parent,fixed);
    const g=consider(trial(runs));
    const fill=g.volume/capacity;
    const fitness=g.preferred*(demand+1)+(goal==='count'?g.count+4*fill:fill*demand+g.count/demand)-g.bins;
    if(reset)pool.length=0;
    const value=fitness+random()*.6;
    if(pool.length<25||value>pool[pool.length-1].fitness){
      pool.push({fitness:value,runs});
      pool.sort((a,b)=>b.fitness-a.fitness);
      if(pool.length>25)pool.pop();
    }
  }
  // Unlike envelope trials, this pass can fit a carton inside a recess,
  // interlock prisms, and use the flat ledges of a turned profile.
  if(hasShapes&&!enough()&&time()-started<6500){
    phase='按真实轮廓复核空隙';
    progress();
    const alternatives=orders.flatMap(ids=>[0,1,4,5].map(variant=>({ids:ids.concat(eligible.filter(i=>!quantities[i])),variant})));
    consider(solvePrisms(input,solveLoad,{alternatives,anchors,stop:()=>time()-started>7500},update));
  }
  if(!enough())fillOpen();
  return result();
}

// Resolve one box and all waiting pieces only. Compact indices in the
// subproblem so zero-demand rows never enter input validation. Other
// containers are copied through verbatim, including their loading order.
export function rearrangeBox(input:LoadInput,plan:LoadPlan,box:number,report?:(progress:SearchProgress)=>void):SearchResult{
  if(!Number.isInteger(box)||box<0||box>plan.bins.length||box>=(input.bin.limit??Infinity))
    throw Error('当前箱号无效。');
  checkLoadPlan(input,{...plan,bins:plan.bins.filter(b=>b.length)});
  const load=plan.bins[box]??[],counts=plan.unplaced.slice();
  for(const p of load)counts[p.item]++;
  const ids=counts.flatMap((quantity,i)=>quantity?[i]:[]);
  if(!ids.length)return {plan,attempts:0,improved:false};
  const sub:LoadInput={goal:input.goal,bin:{...input.bin,limit:1},
    items:ids.map(i=>({...input.items[i],quantity:counts[i]}))};
  const initial:LoadPlan={bins:load.length?[load.map(p=>({...p,item:ids.indexOf(p.item)}))]:[],
    unplaced:ids.map(i=>plan.unplaced[i])};
  const result=rearrange(sub,initial,report?status=>report({...status,
    phase:'第 '+(box+1)+' 箱 · '+status.phase,
  }):undefined);
  if(!result.improved)return {...result,plan};
  const bins=plan.bins.slice(),unplaced=plan.unplaced.slice();
  bins[box]=(result.plan.bins[0]??[]).map(p=>({...p,item:ids[p.item]}));
  for(const [i,id] of ids.entries())unplaced[id]=result.plan.unplaced[i];
  const next={bins,unplaced};
  checkLocks(plan,next);
  checkLoadPlan(input,{...next,bins:bins.filter(b=>b.length)});
  return {...result,plan:next};
}
