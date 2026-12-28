import {directions,flatBase,type Direction} from './directions';
import {prismFrame,prismVolume,oversize} from './prism';
import {supportLevels,blockedContact,bodiesOverlap,supportIssue} from './sideContact';
import type {LoadInput,LoadPlan,Placement,Size} from './solver';
import {kg,m3,metrics,sizeText} from './model';

export type Room={index:number;mass:number;space:number};
export function remaining(input:LoadInput,boxes:Placement[],index=0):Room{
  const {bin}=input,used=metrics(input,boxes);
  return {index,mass:(bin.capacity??Infinity)-used.weight,space:Math.max(0,prismVolume(bin)-used.space)};
}
export function rooms(input:LoadInput,plan:LoadPlan){
  return plan.bins.map((box,i)=>remaining(input,box,i));
}

type Reason='weight'|'size'|'direction'|'capacity'|'volume'|'mixed'|'available'|'geometry'|'support'|'blocked'|'gap';
export type Cause={code:Reason;title:string;info:string;action:string};
export function diagnose(input:LoadInput,plan:LoadPlan,id:number,stats=rooms(input,plan)){
  const {bin,items}=input,item=items[id];
  const shapes=directions(item,bin);
  const pose=item.rotation==='manual'?prismFrame(item,item.manualTurn!):item;
  const volume=prismVolume(item);
  const reasons:Cause[]=[];
  const canOpen=plan.bins.length<(bin.limit??Infinity);
  if(item.weight>(bin.capacity??Infinity))reasons.push({code:'weight',title:'单件超重',
    info:'单重 '+kg(item.weight)+' kg，超过单箱限重 '+kg(bin.capacity!)+' kg。',
    action:'核对重量与单位，或选用额定载重足够的容器。'});
  if(!shapes.length){
    const other=directions({...item,rotation:'free',manualTurn:undefined},bin)[0];
    const which=item.rotation==='manual'?'手动锁定的方向':item.rotation==='fixed'?'固定方向':'当前方向';
    reasons.push(other?{code:'direction',title:'旋转方向受限',
      info:which+'超出容器内'+oversize(pose,bin)+'。改用 '+sizeText(other)+' mm 的朝向可放入空箱。',
      action:'如货物允许，可调整旋转方式或手动方向。保留当前方向时需更换容器。'}:
      {code:'size',title:'单件尺寸超限',info:'单件 '+sizeText(item)+' mm，任何直角方向都无法放入 '+sizeText(bin)+' mm 的空箱。',
      action:'核对尺寸与单位，或选择内尺寸更大的容器。'});
  }
  const heavy=(s:Room)=>s.mass<item.weight;
  const large=(s:Room)=>s.space<volume*(1-1e-11);
  const feasible=stats.filter(s=>!heavy(s)&&!large(s));
  if(!reasons.length){
    if(canOpen)reasons.push({code:'available',title:'仍有空箱可用',info:'该货物可按允许方向放入新箱，现有用箱数尚未达到上限。',action:'运行全局重排，重新分配各箱货物。'});
    else if(!feasible.length){
      const action='可全局重排或指定优先装载。如有更多容器，可增加箱数。';
      if(stats.every(heavy))reasons.push({code:'capacity',title:'各箱剩余载重不足',
        info:'单件需要 '+kg(item.weight)+' kg，当前各箱最多还可承载 '+kg(Math.max(...stats.map(s=>s.mass)))+' kg。',action});
      if(stats.every(large))reasons.push({code:'volume',title:'各箱剩余容积不足',
        info:'单件体积 '+m3(volume)+' m³，当前单箱最大剩余容积为 '+m3(Math.max(...stats.map(s=>s.space)))+' m³。',action});
      if(!reasons.length)reasons.push({code:'mixed',title:'载重和容积无法在同一箱满足',
        info:'有的箱子剩余载重足够，有的箱子剩余容积足够，当前没有一箱同时满足两项要求。',action});
    }
  }
  return {pose,volume,shapes,canOpen,reasons,feasible};
}

export type Probe={
  checked:number;collision:number;blocked:number;support:number;uncertain:number;capped:boolean;
  seat?:{bin:number;placement:Placement};
};

function offsets(size:number,limit:number,boxes:Placement[],x:boolean){
  const max=limit-size,values=new Set([0,max]);
  const add=(value:number)=>{if(value>=0&&value<=max)values.add(value);};
  for(const q of boxes){
    const start=x?q.x:q.y,end=start+(x?q.length:q.width);
    add(start);add(end);add(start-size);add(end-size);
    if(q.footprint&&q.axis!==(x?'x':'y')){
      const i=x||q.axis?0:1;
      const step=Math.max(1,Math.ceil(q.footprint.length/12));
      for(let k=0;k<q.footprint.length;k+=step){
        const v=start+q.footprint[k][i];
        add(Math.floor(v));add(Math.ceil(v)-size);
      }
    }
  }
  return [...values];
}

// A probe changes nothing. Classify collisions before support, so an occupied
// point is never counted as an unsupported but otherwise empty location.
function probeAt(p:Placement,load:Placement[],input:LoadInput){
  const nearby:Placement[]=[];
  for(const q of load){
    if(q.z+q.height<p.z||q.z>p.z+p.height||q.x+q.length<=p.x||p.x+p.length<=q.x||
      q.y+q.width<=p.y||p.y+p.width<=q.y)continue;
    if(bodiesOverlap(p,q))return 'collision';
    nearby.push(q);
  }
  for(const q of nearby)if((!input.items[q.item].stackable&&blockedContact(p,q))||
    (!input.items[p.item].stackable&&blockedContact(q,p)))return 'blocked';
  if(p.z&&!flatBase(p))return 'support';
  const issue=supportIssue(p,nearby,input.items);
  return issue==='unsupported'?'support':issue;
}

// Boundary contacts cover many normal loading positions, but are not an
// infeasibility proof. Interrupted probes keep their sample counts.
export function probe(input:LoadInput,plan:LoadPlan,id:number,options:Direction[],available:Room[],
  budget=16000,until=Infinity):Probe{
  const result:Probe={checked:0,collision:0,blocked:0,support:0,uncertain:0,capped:false};
  const {bin}=input;
  for(const room of available){
    const load=plan.bins[room.index];
    const levels=[...new Set([0,...load.flatMap(supportLevels)])].sort((a,b)=>a-b);
    const choices=options.map(s=>({s,xs:offsets(s.length,bin.length,load,true),ys:offsets(s.width,bin.width,load,false)}));
    for(const z of levels)for(const {s,xs,ys} of choices){
      if(z+s.height>bin.height)continue;
      for(const y of ys)for(const x of xs){
        if(result.checked>=budget||performance.now()>until){result.capped=true;return result;}
        result.checked++;
        const placement={item:id,...s,x,y,z};
        try{
          const issue=probeAt(placement,load,input);
          if(issue)result[issue]++;
          else{result.seat={bin:room.index,placement};return result;}
        }catch{result.uncertain++;}
      }
    }
  }
  return result;
}

export function finding(test:Probe,pose:Size):Cause{
  const {seat,blocked,support}=test;
  if(seat){
    const {x,y,z}=seat.placement;
    return {code:'gap',title:'检测到可用位置',info:'第 '+(seat.bin+1)+' 箱，起点 ('+[x,y,z].join(', ')+') mm，方向尺寸 '+sizeText(seat.placement)+' mm。',
      action:'可运行全局重排，先尝试补入该空位，再比较整单结果。'};
  }
  const action='尝试全局重排，为该货物预留位置。也可勾选优先装载，或在有库存时增加箱数。';
  if(blocked)return {code:'blocked',title:'候选位置受到禁叠限制',info:'有 '+blocked+' 个无碰撞位置接触了禁止堆叠的顶面。'+
    (support?'另有 '+support+' 个位置缺少支撑。':''),action};
  if(support)return {code:'support',title:'候选位置缺少完整支撑',
    info:'有 '+support+' 个无碰撞位置缺少完整支撑。'+(pose.axis?'侧放货物需要平整的接触面才能放在上层。':'容积足够时，顶部仍可能有高差或空隙。'),action};
  return {code:'geometry',title:'未找到连续可用的空位',
    info:'剩余容积和载重足够，但在已检查的位置没有找到同时满足尺寸、朝向和支撑要求的放法。',action};
}
