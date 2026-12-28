import {readInput,type Draft,type Job} from './model';
import {directions} from './directions';
import {blockedContact,bodiesOverlap,supportIssue,supportLevels} from './sideContact';
import {checkLoadPlan,placedAxes} from './validate';
import type {LoadInput,LoadPlan,Placement} from './solver';

export type Point3=Pick<Placement,'x'|'y'|'z'>;
export type Axis=keyof Point3;
export const mmAxes=['x','y','z'] as const;
const span={x:'length',y:'width',z:'height'} as const;
export type Problem={message:string;index?:number};
export const pinned=(plan?:LoadPlan)=>!!plan?.bins.some(load=>load.some(p=>p.locked));
export const lockCount=(plan:LoadPlan)=>plan.bins.reduce((n,b)=>n+b.filter(p=>p.locked).length,0);
export const samePosition=(p:Point3,q:Point3)=>p.x===q.x&&p.y===q.y&&p.z===q.z;
export const samePose=(p:Placement,q:Placement)=>p.item===q.item&&p.turn===q.turn&&
  p.length===q.length&&p.width===q.width&&p.height===q.height;
const overlapXY=(a:Placement,b:Placement)=>a.x<b.x+b.length&&b.x<a.x+a.length&&a.y<b.y+b.width&&b.y<a.y+a.width;

export function checkLocks(before:LoadPlan,after:LoadPlan){
  for(const [bin,load] of before.bins.entries())for(const p of load){
    if(p.locked&&!after.bins[bin]?.some(q=>q.locked&&samePose(p,q)&&samePosition(p,q)))
      throw Error('第 '+(bin+1)+' 箱有锁定货物的位置或方向发生变化。');
  }
}

// Preserve the entire support chain of a pinned piece. Supporting boxes
// are temporary anchors and never acquire a saved lock of their own.
export function anchorsOf(load:Placement[]){
  const fixed=new Set(load.filter(p=>p.locked));
  for(const p of fixed){
    if(!p.z)continue;
    for(const q of load)if(!fixed.has(q)&&q.z<p.z&&q.z+q.height>=p.z&&overlapXY(p,q)&&blockedContact(p,q))
      fixed.add(q);
  }
  return load.filter(p=>fixed.has(p));
}

export function lockedBins(plan:LoadPlan){
  const anchors=plan.bins.map(anchorsOf);
  while(anchors.length&&!anchors[anchors.length-1].length)anchors.pop();
  return anchors;
}

export function blankPlan(input:LoadInput):LoadPlan{
  return {bins:[],unplaced:input.items.map(c=>c.quantity)};
}

export function unfilled(input:LoadInput,bins:Placement[][]):LoadPlan{
  const plan=blankPlan(input);
  for(const b of bins)for(const p of b)plan.unplaced[p.item]--;
  return {...plan,bins};
}

// In the editor an empty box can temporarily precede an occupied box.
// Never change the saved number of a locked container by compacting it.
export function finishPlan(input:LoadInput,plan:LoadPlan):LoadPlan{
  const bins=plan.bins.filter(b=>b.length);
  const result={...plan,bins};
  if(bins.some((b,i)=>b!==plan.bins[i]&&b.some(p=>p.locked)))
    throw Error('锁定箱之前有空箱。请先补入货物，或解除后续箱的位置锁定。');
  checkLoadPlan(input,result);
  return result;
}

export function setLock(plan:LoadPlan,box:number,index:number,value:boolean):LoadPlan{
  const bins=plan.bins.map((load,b)=>box>=0&&box!==b?load:load.map((p,i)=>{
    if((index>=0&&i!==index)||!!p.locked===value)return p;
    const {locked,...rest}=p;
    return value?{...p,locked:true}:rest;
  }));
  return {...plan,bins};
}

function changeBox(input:LoadInput,plan:LoadPlan,box:number,next:Placement[]){
  const bins=plan.bins.slice();
  if(box<0||box>bins.length||box>=(input.bin.limit??Infinity))throw Error('容器数量已达上限。');
  bins[box]=next;
  while(bins.length&&!bins[bins.length-1].length)bins.pop();
  const result=unfilled(input,bins);
  checkLocks(plan,result);
  checkLoadPlan(input,{...result,bins:bins.filter(b=>b.length)});
  return result;
}

export function park(input:LoadInput,plan:LoadPlan,box:number,index?:number){
  const load=plan.bins[box]??[];
  const anchors=anchorsOf(load);
  if(index===undefined)return changeBox(input,plan,box,anchors);
  const p=load[index];
  if(!p||p.locked)throw Error('请先解锁这件货物。');
  if(anchors.includes(p))throw Error('该件正在承托锁定货物，请先处理上层货物。');
  const rest=load.filter(q=>q!==p);
  for(const q of rest)if(q.z>p.z&&q.z<=p.z+p.height&&overlapXY(p,q)&&supportIssue(q,rest,input.items))
    throw Error('移出会使上层货物失去支撑，请先移出上层货物。');
  return changeBox(input,plan,box,rest);
}

export function newPlacement(input:LoadInput,item:number):Placement|undefined{
  const shape=directions(input.items[item],input.bin)[0];
  return shape?{...shape,item,x:0,y:0,z:0}:undefined;
}

// Construct once at drag start. Only the moved body and objects it used
// to support can change validity, so pointer movement needs no full re-solve.
export function movement(input:LoadInput,plan:LoadPlan,box:number,index:number){
  const {bin,items}=input;
  const load=plan.bins[box]??[],start=load[index];
  const neighbors=load.filter((_,i)=>i!==index);
  const mass=neighbors.reduce((n,p)=>n+items[p.item].weight,0);
  const levels=[...new Set([0,...neighbors.flatMap(q=>items[q.item].stackable?supportLevels(q):[])])].sort((a,b)=>a-b);
  const above=start?neighbors.filter(q=>q.z>start.z&&q.z<=start.z+start.height&&overlapXY(start,q)):[];
  const issue=(p:Placement):Problem|undefined=>{
    if(start?.locked)return {message:'位置已锁定，请先解锁。'};
    if(index>=0&&(!start||start.item!==p.item))return {message:'货物已变更，请重新选择。'};
    if(index<0&&!plan.unplaced[p.item])return {message:'此类货物已全部装入。'};
    if(!Number.isInteger(box)||box<0||box>loadLimit(plan,bin.limit))return {message:'容器数量已达上限。'};
    if(!placedAxes(items[p.item],p))return {message:'指定朝向不符合该货物的旋转限制。'};
    if(mmAxes.some(a=>!Number.isSafeInteger(p[a])))return {message:'坐标须为整数毫米。'};
    const outside=mmAxes.filter(a=>p[a]<0||p[a]+p[span[a]]>bin[span[a]]);
    if(outside.length)return {message:outside.join('、').toUpperCase()+' 方向超出箱体边界。'};
    if(mass+items[p.item].weight>(bin.capacity??Infinity))return {message:'超过单箱最大载重。'};
    try{
      for(const q of neighbors){
        if(!overlapXY(p,q)||p.z>q.z+q.height||p.z+p.height<q.z)continue;
        const hit=(message:string)=>({index:load.indexOf(q),message});
        if(bodiesOverlap(p,q))return hit('与箱内第 '+(load.indexOf(q)+1)+' 件货物碰撞。');
        if(!items[q.item].stackable&&blockedContact(p,q))return hit('下方货物禁止顶面堆叠。');
        if(!items[p.item].stackable&&blockedContact(q,p))return hit('该货物顶面禁止堆叠。');
      }
      const support=supportIssue(p,neighbors,items);
      if(support)return {message:support==='blocked'?'下方货物禁止顶面堆叠。':'底面缺少完整支撑。'};
      if(above.length){
        const next=[...neighbors,p];
        for(const q of above)if(supportIssue(q,next,items))return {
          message:'移动会使上层第 '+(load.indexOf(q)+1)+' 件货物失去支撑。',index:load.indexOf(q)};
      }
    }catch{return {message:'无法确认轮廓接触，请换一个位置。'};}
  };
  function commit(p:Placement){
    const reason=issue(p);
    if(reason)throw Error(reason.message);
    const next=load.slice();
    if(start)next[index]=p;else next.push(p);
    // A newly stacked box must follow all of its supports in playback.
    next.sort((a,b)=>a.z-b.z);
    const result=changeBox(input,plan,box,next);
    return {plan:result,index:next.indexOf(p)};
  }
  return {start,neighbors,levels,issue,commit};
}

function loadLimit(plan:LoadPlan,limit:number|null){
  return Math.min(plan.bins.length,(limit??Infinity)-1);
}

// A partially typed field must not accidentally discard a lock. While
// the new values would invalidate the anchors we keep the last valid job
// in storage and the edit in memory. Row IDs survive insertion/deletion.
export type EditJob=Job&{hold?:{plan:LoadPlan;ids:number[];warning:string}};
export function editPreservingLocks(job:EditJob,draft:Draft,replaceList=false):EditJob{
  if(!job.hold&&!pinned(job.plan))return {draft};
  const plan=job.hold?.plan??job.plan!;
  const old=job.draft.items;
  const previous=job.hold?.ids??old.map((_,i)=>i);
  const ids=draft.items.map((row,i)=>{
    const j=old.indexOf(row);
    if(j!==-1)return previous[j];
    return !replaceList&&draft.items.length===old.length?previous[i]:-1;
  });
  const wait=(warning:string):EditJob=>({draft,hold:{plan,ids,warning}});
  let input:LoadInput;
  try{input=readInput(draft);}
  catch{return wait('请补全参数。原位置锁定暂时保留。');}
  const map=Array<number>(plan.unplaced.length).fill(-1);
  ids.forEach((id,i)=>{if(id>=0)map[id]=i;});
  function preserve(bins:Placement[][]){
    const mapped=bins.map(load=>load.map(p=>{
      const item=map[p.item];
      if(item===undefined||item<0)throw Error('原货物行已移除。');
      return item===p.item?p:{...p,item};
    }));
    const result=unfilled(input,mapped);
    checkLoadPlan(input,result);
    return {draft,plan:result};
  }
  try{return preserve(plan.bins);}
  catch{
    try{
      const fixed=lockedBins(plan);
      // Keep the numbering of occupied boxes before the last locked one.
      return preserve(fixed.map((b,i)=>b.length?b:[plan.bins[i].find(p=>p.z===0)!]));
    }catch{return wait('新参数与锁定件或其支撑不兼容。请调整参数、撤销编辑或解除锁定。');}
  }
}
