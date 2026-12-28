import type {Direction} from '../directions';
import {prismVolume} from '../prism';
import {outranks,type LoadPlan,type Placement,type Size} from '../solver';
import {binState,overlap,placement,poses,room,spaceVolume,supported,type Corner} from './spaces';
import type {Trial} from './contest';

export type SolverId='box'|'boxstacks';
export type Solve=(mode:SolverId,instance:object,seconds:number,receive:(csv:string)=>void)=>Promise<void>;

type Region=Corner&Size&{index:number;copies:number;capacity:number|null};
const sizeOf=(p:Size)=>({x:p.length,y:p.width,z:p.height});
function same(a:Size,b:Size){return a.length===b.length&&a.width===b.width&&a.height===b.height;}
function swapBase(a:Size,b:Size){return a.length===b.width&&a.width===b.length&&a.height===b.height;}
const fits=(box:Size,d:Size)=>d.length<=box.length&&d.width<=box.width&&d.height<=box.height;
const dim=['length','width','height'] as const;
const letters=['X','Y','Z'] as const;
function rotations(shapes:Direction[],d:Direction,stack:boolean){
  if(stack)return shapes.some(s=>swapBase(s,d))&&d.width!==d.length?['XYZ','YXZ']:['XYZ'];
  const set=new Set<string>();
  for(const shape of shapes){
    const used=new Set<number>();
    // PackingSolver uses the source axes in destination order.
    const rot=dim.map(k=>{
      const i=dim.findIndex((src,j)=>!used.has(j)&&shape[k]===d[src]);
      used.add(i);
      return letters[i];
    }).join('');
    if(rot.length===3)set.add(rot);
  }
  return [...set];
}
function grid(bin:Size,p:Size){
  return Math.floor(bin.length/p.length)*Math.floor(bin.width/p.width)*Math.floor(bin.height/p.height);
}

// Session certificates are pattern CSV, not a flat list of placements.
// Each BIN entry can stand for multiple identical loaded containers.
export function readCertificate(csv:string,ids:number[],options:Direction[][]){
  const lines=csv.trim().split(/\r?\n/);
  const columns=lines.shift()?.split(',')??[];
  const col=(key:string)=>columns.indexOf(key);
  const patterns=new Map<number,{copies:number;load:Placement[]}>();
  for(const line of lines){
    const fields=line.split(',');
    const get=(key:string)=>Number(fields[col(key)]);
    const type=fields[col('TYPE')],bin=get('BIN');
    if(type==='BIN'){
      const copies=get('COPIES');
      if(Number.isSafeInteger(copies)&&copies>0&&copies<=1000)
        patterns.set(bin,{copies,load:[]});
      continue;
    }
    if(type!=='ITEM')continue;
    const item=ids[get('ID')],group=patterns.get(bin);
    if(!group||item===undefined)continue;
    const d=options[item].find(d=>same(d,{length:get('LX'),width:get('LY'),height:get('LZ')}));
    const x=get('X'),y=get('Y'),z=get('Z');
    if(!d||![x,y,z].every(a=>Number.isSafeInteger(a)&&a>=0))continue;
    group.load.push(placement(item,d,{x,y,z}));
  }
  return [...patterns.values()];
}

export function packingSolver(t:Trial,mode:SolverId,solve:Solve){
  const {input,initial}=t,{items,bin,goal}=input;
  const stack=mode==='boxstacks';
  const options=poses(input),volumes=items.map(prismVolume);
  const maxVolume=Math.max(...volumes);
  const total=initial.unplaced.reduce((a,b)=>a+b,0);

  function describe(plan:LoadPlan,r:Region,variation:number,seed:boolean){
    const ids:number[]=[],groups=new Map<string,number>();
    const types=[];
    const order=items.map((_,i)=>i).sort((i,j)=>Number(!!items[j].priority)-Number(!!items[i].priority)||
      (goal==='count'&&variation===0?volumes[i]-volumes[j]:volumes[j]-volumes[i]));
    for(const i of order){
      const cargo=items[i];
      if(!plan.unplaced[i]||cargo.weight>(r.capacity??Infinity))continue;
      const directions=options[i].filter(s=>fits(r,s));
      if(!directions.length)continue;
      if(stack&&variation)directions.sort((a,b)=>variation===1?
        grid(r,b)-grid(r,a)||a.height-b.height:a.length*a.width-b.length*b.width);
      const base=directions[0],turns=rotations(directions,base,stack);
      const footprint=[base.length,base.width,turns.join('/'),cargo.stackable].join(',');
      if(!groups.has(footprint))groups.set(footprint,groups.size);
      // A whole-volume pass can avoid towers of small boxes with unsupported
      // side overhangs. Every candidate still uses the same final objective.
      const byCount=goal==='count'&&(stack||variation===0);
      const value=byCount?1:Math.max(1,Math.round(1000000*volumes[i]/maxVolume));
      const profit=value+(cargo.priority?(byCount?1:1000000)*(total+1):0);
      const copies=seed?Math.min(plan.unplaced[i],8):plan.unplaced[i];
      types.push({...sizeOf(base),copies,profit,weight:cargo.weight,rotations:turns,
        ...(stack?{stackability_id:groups.get(footprint)}:{}),
        ...(!cargo.stackable?(stack?{maximum_stackability:1}:{maximum_weight_above:0}):{})});
      ids.push(i);
      if(seed)break;
    }
    const instance={
      objective:!seed&&r.copies>1&&bin.limit===null?'bin-packing':'knapsack',
      bin_types:[{...sizeOf(r),copies:seed?1:r.copies,...(r.capacity===null?{}:{maximum_weight:r.capacity})}],
      item_types:types,
    };
    return {ids,instance};
  }

  function decode(csv:string,before:LoadPlan,r:Region,ids:number[]){
    const patterns=readCertificate(csv,ids,options);
    const left=before.unplaced.slice(),bins=before.bins.slice();
    let processed=0;
    for(const {copies,load} of patterns){
      const sorted=load.sort((a,b)=>a.z-b.z);
      for(let k=0;k<copies&&processed<r.copies;k++){
        const index=r.index+processed++;
        const row=bins[index]?.slice()??[];
        let remaining=r.capacity??Infinity;
        for(const q of sorted){
          const item=items[q.item];
          if(!left[q.item]||item.weight>remaining||q.x+q.length>r.length||
            q.y+q.width>r.width||q.z+q.height>r.height)continue;
          const p={...q,x:q.x+r.x,y:q.y+r.y,z:q.z+r.z};
          // PackingSolver permits less than full bottom support. Retain
          // only positions that meet this workspace's stricter contact rule.
          if(row.some(other=>overlap(p,other))||!supported(input,row,p))continue;
          row.push(p);remaining-=item.weight;left[q.item]--;
        }
        if(row.length)bins[index]=row;
        else break;
      }
    }
    return {bins:bins.filter(Boolean),unplaced:left};
  }

  async function search(before:LoadPlan,r:Region,variation:number,seed=false,share=1){
    const {ids,instance}=describe(before,r,variation,seed);
    if(!ids.length||t.stopped())return before;
    let best=before,rank=t.grade(best).rank;
    const time=Math.max(.04,(t.remaining()-70)/1000*share);
    await solve(mode,instance,Math.min(time,seed ? .18 : stack?2.5:5),csv=>{
      if(t.stopped()||!csv.includes('ITEM,'))return;
      const next=decode(csv,before,r,ids);
      const score=t.grade(next);
      if(outranks(score.rank,rank)){
        t.offer(next);best=next;rank=score.rank;
      }
    });
    return best;
  }

  function free(plan:LoadPlan,index:number){
    const b=binState(input,plan.bins[index]);
    const regions=b.spaces.filter(e=>{
      if(!e.z)return true;
      return b.load.some(p=>p.z+p.height===e.z&&input.items[p.item].stackable&&
        p.x<e.right&&p.x+p.length>e.x&&p.y<e.back&&p.y+p.width>e.y);
    });
    // If an EMS starts outside the platform, also try the intersection with
    // its top. This gives the solver a supported origin for a smaller tower.
    for(const e of regions.slice())if(e.z){
      for(const p of b.load)if(input.items[p.item].stackable&&p.z+p.height===e.z){
        const x=Math.max(e.x,p.x),y=Math.max(e.y,p.y);
        const right=Math.min(e.right,p.x+p.length),back=Math.min(e.back,p.y+p.width);
        if(x<right&&y<back&&(x!==e.x||y!==e.y))regions.push({...e,x,y,right,back});
      }
    }
    return regions.sort((a,b)=>spaceVolume(b)-spaceVolume(a)).map(e=>({
        ...room(e),x:e.x,y:e.y,z:e.z,index,copies:1,capacity:bin.capacity===null?null:bin.capacity-b.mass,
      }));
  }
  function fresh(plan:LoadPlan):Region{
    return {...bin,x:0,y:0,z:0,index:plan.bins.length,
      copies:Math.min(plan.unplaced.reduce((a,b)=>a+b,0),(bin.limit??Infinity)-plan.bins.length)};
  }
  async function fill(plan:LoadPlan,index:number,variant:number,maxSteps:number){
    const tried=new Set<string>();
    let regions=free(plan,index);
    for(let step=0;step<maxSteps&&t.remaining()>75&&plan.unplaced.some(Boolean);step++){
      const r=regions.find(s=>{
        const k=JSON.stringify(s);
        if(tried.has(k))return false;
        tried.add(k);
        return describe(plan,s,variant,false).ids.length>0;
      });
      if(!r)break;
      const better=await search(plan,r,variant,false,step===0 ? .39 : .19);
      if(plan!==better){
        plan=better;
        if(plan.unplaced.some(Boolean))regions=free(plan,index);
      }
    }
    return plan;
  }
  return async()=>{
    const warm=initial.bins.flatMap((_,i)=>free(initial,i)).find(r=>describe(initial,r,0,true).ids.length)??fresh(initial);
    if(warm.copies>0&&!t.stopped()){
      const partial=await search(initial,warm,0,true,.17);
      if(partial.unplaced.every(v=>!v))return;
    }
    const attempts=stack?(options.some(row=>row.some(d=>row[0].height!==d.height))?3:1):
      total>1&&items.length>1?2:1;
    for(let variant=0;variant<attempts&&!t.stopped();variant++){
      let plan=initial;
      // A solver with no obstacle API receives translated, empty,
      // rectangular subproblems. No locked cargo is ever sent as demand.
      for(let i=0;i<initial.bins.length&&!t.stopped()&&plan.unplaced.some(Boolean);i++)
        plan=await fill(plan,i,variant,14);
      const r=fresh(plan);
      if(r.copies>0&&!t.stopped())plan=await search(plan,r,variant,false,1/(attempts-variant));
      if(!stack){
        // Re-solve the open parts of a pattern after the full-support filter.
        for(let i=initial.bins.length;i<plan.bins.length&&t.remaining()>100&&plan.unplaced.some(Boolean);i++)
          plan=await fill(plan,i,variant,12);
      }
      t.offer(plan);
      if(!plan.unplaced.some(Boolean)&&plan.bins.length===1)return;
    }
  };
}

