import {directions,type Direction} from './directions';
import type {Cargo, LoadInput, LoadPlan, Placement, Size} from './solver';
import {baseArea, overlapArea, rectangle, prismVolume, supported, type Footprint} from './prism';
import {blockedContact, bodiesOverlap, supportIssue, supportLevels} from './sideContact';
import {checkLoadPlan} from './validate';
import {inside,intersects} from '../geometry/normalize';
import {orient2d} from 'robust-predicates';

type Kind = {id:number; cargo:Cargo; shapes:Direction[]; volume:number; minBase:number};
type Box = {load:Placement[]; weight:number; volume:number};
type Order = (a:Kind,b:Kind)=>number;

// Use all vertices on simple profiles and a bounded set of extrema and
// evenly spaced vertices on densely sampled strokes. Only *candidate*
// translations are sampled; acceptance always uses the complete polygon.
function contacts(p:Size):Footprint{
  if(p.axis&&p.footprint){
    // The second section coordinate is height, never a floor offset.
    const points=rectangle(p);
    const offsets=Array.from(new Set(p.footprint.map(pt=>pt[0]))).sort((a,b)=>a-b);
    for(let i=1;i<offsets.length-1;i+=Math.max(1,Math.ceil((offsets.length-2)/6))){
      const d=offsets[i];
      if(p.axis==='x')points.push([0,d],[p.length,d]);
      else points.push([d,0],[d,p.width]);
    }
    return points;
  }
  const ring=p.footprint??rectangle(p);
  if(ring.length<=12)return ring;
  const vertices=new Set([ring.find(pt=>pt[0]===0),ring.find(pt=>pt[1]===0),
    ring.find(pt=>pt[0]===p.length),ring.find(pt=>pt[1]===p.width)]);
  for(let i=0;i<4;i++)vertices.add(ring[Math.floor(i*ring.length/4)]);
  return Array.from(vertices).filter((p):p is [number,number]=>!!p);
}

// A vertex strictly inside the other footprint proves a collision. A missed
// test proves nothing: shared vertices/edges and crossings still use clipping.
function contact(p:Placement,q:Placement):number|undefined{
  const a=p.footprint??rectangle(p);
  const x=q.x-p.x,y=q.y-p.y;
  const b:Footprint=(q.footprint??rectangle(q)).map(([u,v])=>[u+x,v+y]);
  for(const [from,to] of [[a,b],[b,a]]){
    const step=Math.ceil(from.length/6);
    for(let i=0;i<from.length;i+=step)if(inside(from[i],to))return 1;
  }
  // Disjoint boundaries plus neither ring contained in the other gives
  // zero intersection. Only test edges entering the common bounding box.
  const x0=Math.max(0,x),y0=Math.max(0,y),x1=Math.min(p.length,x+q.length),y1=Math.min(p.width,y+q.width);
  let touch=false;
  for(let i=0;i<a.length;i++){
    const u=a[i],v=a[(i+1)%a.length];
    if(Math.max(u[0],v[0])<x0||Math.min(u[0],v[0])>x1||Math.max(u[1],v[1])<y0||Math.min(u[1],v[1])>y1)continue;
    for(let j=0;j<b.length;j++){
      const c=b[j],d=b[(j+1)%b.length];
      if(!intersects(u,v,c,d))continue;
      if(orient2d(...u,...v,...c)&&orient2d(...u,...v,...d)&&
         orient2d(...c,...d,...u)&&orient2d(...c,...d,...v))return 1;
      touch=true;
    }
  }
  return touch?undefined:0;
}

// Each extreme point of a supported base must lie in at least one of
// the top faces. Reject obviously uncovered points before computing areas.
function couldCover(p:Placement,under:Placement[]){
  for(const [a,b] of contacts(p)){
    const x=p.x+a,y=p.y+b;
    if(!under.some(q=>{
      if(x<q.x||y<q.y||x>q.x+q.length||y>q.y+q.width)return false;
      if(!q.footprint)return true;
      const pt:[number,number]=[x-q.x,y-q.y];
      return inside(pt,q.footprint)||q.footprint.some((v,i,ring)=>intersects(pt,pt,v,ring[(i+1)%ring.length]));
    }))return false;
  }
  return true;
}

// Repeated parts often have exactly the same contact in many layers. Cache
// by item, orientation, and relative translation, only within this solve.
function intersections(){
  const memo=new Map<string,number>();
  const face=(p:Placement)=>p.item+':'+(p.turn??(p.length+'x'+p.width));
  return (p:Placement,q:Placement,collision=false)=>{
    if(!p.footprint&&!q.footprint)return overlapArea(p,q);
    const key=face(p)+'/'+face(q)+'/'+(p.x-q.x)+'/'+(p.y-q.y);
    const cached=memo.get(key);
    if(cached!==undefined&&(collision||cached>=0))return cached;
    let area:number;
    try{
      const quick=collision?contact(p,q):undefined;
      // -1 is a proven collision whose exact area has not yet been needed.
      area=quick===undefined?overlapArea(p,q):-quick;
    }
    catch{return NaN;} // If clipping is indeterminate, skip this position.
    if(memo.size<30000)memo.set(key,area);
    return area;
  };
}

export function solvePrisms(input:LoadInput,
                            cartonSolver:(input:LoadInput)=>LoadPlan,
                            search?:{anchors?:Placement[][];alternatives:{ids:number[];variant:number}[];stop:()=>boolean},
                            update?:(plan:LoadPlan)=>void):LoadPlan{
  const {items,bin,goal}=input;
  const demand=items.map(c=>c.quantity);
  let best:LoadPlan={bins:[],unplaced:demand.slice()};
  // Check dimensions, shape simplicity, load limits and allowed axes before
  // generating candidates. The normal validator also checks the final plan.
  checkLoadPlan(input,best);
  const limit=bin.limit??Infinity, capacity=bin.capacity??Infinity;
  const space=bin.length*bin.width*bin.height;
  const kinds:Kind[]=[];
  let eligible=0, volumeSum=0, weightSum=0;
  for(const [id,cargo] of items.entries()){
    if(cargo.weight>capacity)continue;
    const shapes=directions(cargo,bin);
    if(!shapes.length)continue;
    const volume=prismVolume(cargo);
    kinds.push({id,cargo,shapes,volume,minBase:Math.min(...shapes.map(s=>s.axis?s.length*s.width:baseArea(s)))});
    eligible+=cargo.quantity;
    volumeSum+=volume*cargo.quantity;
    weightSum+=cargo.weight*cargo.quantity;
  }
  if(!eligible)return best;
  const lowerBound=Math.max(1,Math.ceil(volumeSum/space-1e-10),Math.ceil(weightSum/capacity));
  const intersection=intersections();
  const hasSides=kinds.some(k=>k.shapes.some(s=>s.axis));
  const conflicts=new Map<string,boolean>();
  function collides(p:Placement,q:Placement){
    if(!p.axis&&!q.axis)return intersection(p,q,true)!==0;
    const id=(p:Placement)=>p.item+':'+(p.turn??[p.length,p.width,p.height].join('x'));
    const key=id(p)+'/'+id(q)+'/'+(p.x-q.x)+'/'+(p.y-q.y)+'/'+(p.z-q.z);
    const cached=conflicts.get(key);
    if(cached!==undefined)return cached;
    const result=bodiesOverlap(p,q);
    if(conflicts.size<30000)conflicts.set(key,result);
    return result;
  }

  function validSpatial(p:Placement,load:Placement[]){
    const nearby:Placement[]=[];
    try{
      for(let j=load.length-1;j>=0;j--){
        const q=load[j],top=q.z+q.height;
        if(top<p.z||q.z>p.z+p.height||p.x+p.length<=q.x||q.x+q.length<=p.x||
          p.y+p.width<=q.y||q.y+q.width<=p.y)continue;
        if(top>p.z&&q.z<p.z+p.height&&collides(p,q))return false;
        if((p.axis||q.axis)&&((!items[q.item].stackable&&blockedContact(p,q))||
           (!items[p.item].stackable&&blockedContact(q,p))))return false;
        if(p.z&&q.z<=p.z)nearby.push(q);
      }
      return !p.z||supportIssue(p,nearby,items)===undefined;
    }catch{return false;}
  }

  function valid(p:Placement,load:Placement[]){
    if(hasSides)return validSpatial(p,load);
    const under:Placement[]=[];
    let possible=0;
    for(let j=load.length-1;j>=0;j--){
      const q=load[j], top=q.z+q.height;
      if(top<p.z||q.z>=p.z+p.height||p.x+p.length<=q.x||q.x+q.length<=p.x||
         p.y+p.width<=q.y||q.y+q.width<=p.y)continue;
      if(top===p.z&&items[q.item].stackable){
        const dx=Math.min(p.x+p.length,q.x+q.length)-Math.max(p.x,q.x);
        const dy=Math.min(p.y+p.width,q.y+q.width)-Math.max(p.y,q.y);
        possible+=dx*dy;
        under.push(q);
      }else if((!p.footprint&&!q.footprint)||intersection(p,q,true)!==0)return false;
    }
    if(!p.z)return true;
    // A congruent copy at the identical origin completely supports a column,
    // even if other (interlocking) top faces also overlap its bounding box.
    if(p.footprint&&under.some(q=>q.x===p.x&&q.y===p.y&&q.footprint===p.footprint))return true;
    const need=baseArea(p);
    if(possible<need&&!supported(need,possible))return false;
    // A single support must contain the full extent on both axes.
    if(under.length===1){
      const q=under[0];
      if(possible<p.length*p.width)return false;
      if(!q.footprint)return true;
    }
    if(!couldCover(p,under))return false;
    // Previously accepted top faces at one level have disjoint interiors.
    let covered=0;
    for(const q of under)covered+=intersection(p,q);
    return supported(need,covered);
  }

  // Fill the floor and then each available top level in order. At a fixed
  // level a failed translation cannot become valid by adding more neighbours.
  function fill(box:Box,kind:Kind,count:number,variant:number){
    const {id,cargo,volume}=kind,initial=count;
    const canAdd=()=>count>0&&box.weight+cargo.weight<=capacity&&box.volume+volume<=space*(1+1e-12);
    if(!canAdd())return 0;
    const shapes=kind.shapes.slice();
    if(variant>=5&&cargo.footprint&&cargo.rotation==='free'){
      // Try a different first pose even if the original orientation fits.
      // A small footprint can allow several copies across a narrow floor.
      const capacity=(s:Size)=>Math.floor(bin.length/s.length)*Math.floor(bin.width/s.width)*
        (cargo.stackable?Math.floor(bin.height/s.height):1);
      const group=(s:Direction)=>Math.floor((s.turn??0)/4);
      shapes.sort((a,b)=>(variant===5?0:Number(group(b)===variant-5)-Number(group(a)===variant-5))||
        capacity(b)-capacity(a)||a.height-b.height);
    }else if(variant&&variant<5)shapes.push(...shapes.splice(0,variant%shapes.length));
    const levels=new Set([0]);
    function enqueue(q:Placement){
      if(items[q.item].stackable)
        for(const h of supportLevels(q))if(h>q.z&&h<bin.height)levels.add(h);
    }
    for(const q of box.load)enqueue(q);
    while(levels.size&&canAdd()){
      const z=Math.min(...levels);
      levels.delete(z);
      const options=shapes.filter(p=>p.height<=bin.height-z);
      if(!options.length)continue;
      const anchors=box.load.filter(q=>q.z===z||(q.z<z&&q.z+q.height>=z&&
        items[q.item].stackable&&supportLevels(q).includes(z)));
      const seats=new Set<number>();
      function trySeat(j:number,x:number,y:number){
        const shape=options[j];
        if(!canAdd()||x<0||y<0||x+shape.length>bin.length||y+shape.width>bin.width)return;
        const key=(y*(bin.length+1)+x)*options.length+j;
        if(seats.has(key))return;
        seats.add(key);
        // One variant builds identical columns before starting another
        // footprint; this leaves wider areas for unlike parts on the floor.
        let level=z;
        do{
          const p={...shape,item:id,x,y,z:level};
          if(!valid(p,box.load))return;
          box.load.push(p);
          if(level===z)anchors.push(p);
          box.volume+=volume; box.weight+=cargo.weight; count--;
          level+=p.height;
          enqueue(p);
        }while(variant===4&&cargo.stackable&&level+shape.height<=bin.height&&canAdd());
      }
      // Try contacts with the walls, with neighbouring bounding edges, and
      // directly above a supporting part before exploring re-entrant corners.
      if(!z)for(let j=0;j<options.length;j++)trySeat(j,0,0);
      let cursor=0;
      function neighbours(){
        while(cursor<anchors.length&&canAdd()){
          const q=anchors[cursor++],right=q.x+q.length,back=q.y+q.width;
          for(let j=0;j<options.length&&canAdd();j++){
            const s=options[j];
            if(q.z<z){
              trySeat(j,q.x,q.y);trySeat(j,right-s.length,q.y);
              trySeat(j,q.x,back-s.width);trySeat(j,right-s.length,back-s.width);
            }else{
              if(variant%2)trySeat(j,q.x,back);
              trySeat(j,right,q.y);trySeat(j,q.x,back);
              trySeat(j,q.x-s.length,q.y);trySeat(j,q.x,q.y-s.width);
              trySeat(j,right-s.length,back);trySeat(j,right,back-s.width);
              trySeat(j,right,0);trySeat(j,0,back);
            }
          }
        }
      }
      neighbours();
      if(!z)for(let j=0;j<options.length&&canAdd();j++){
        const x=bin.length-options[j].length,y=bin.width-options[j].width;
        trySeat(j,x,0);trySeat(j,0,y);trySeat(j,x,y);neighbours();
      }
      if(!canAdd())break;
      // Vertex pairs allow overlapping bounding boxes, e.g. two opposing
      // L profiles, or a rectangular carton inside a notch. Test the two
      // nearest integer offsets on each axis when the stroke is fractional.
      const samples=options.map(contacts);
      for(let i=0;i<anchors.length&&canAdd();i++){
        const q=anchors[i];
        if(!q.footprint&&!cargo.footprint)continue;
        // Dense curves on unrelated supporting curves rarely coincide.
        // Same-origin and edge-aligned supports have already been tried.
        if(q.z<z&&q.footprint&&q.footprint.length>12&&cargo.footprint&&cargo.footprint.length>12)continue;
        const verts=contacts(q);
        for(let j=0;j<options.length&&canAdd();j++){
          for(const [u,v] of verts)for(const [a,b] of samples[j]){
            const dx=q.x+u-a,dy=q.y+v-b,x=Math.floor(dx),y=Math.floor(dy);
            trySeat(j,x,y);
            if(dx!==x)trySeat(j,x+1,y);
            if(dy!==y)trySeat(j,x,y+1);
            if(dx!==x&&dy!==y)trySeat(j,x+1,y+1);
          }
        }
        neighbours();
      }
    }
    return initial-count;
  }

  let score:number[]|undefined,settled=false;
  const tried=new Set<string>();
  function pack(compare:Order,variant:number,seed:Placement[][]=[]){
    if(settled)return;
    const order=kinds.slice().sort((a,b)=>(!search&&(Number(!!b.cargo.priority)-Number(!!a.cargo.priority)))||compare(a,b));
    const key=seed.length+':'+variant+':'+order.map(k=>k.id).join(',');
    if(tried.has(key))return;
    tried.add(key);
    const boxes:Box[]=[],left=demand.slice();
    for(const load of seed){
      const box={load:load.slice(),volume:0,weight:0};
      for(const p of load){
        left[p.item]--;
        box.volume+=prismVolume(p);
        box.weight+=items[p.item].weight;
      }
      boxes.push(box);
    }
    for(const k of order){
      for(const box of boxes){
        if(!left[k.id])break;
        left[k.id]-=fill(box,k,left[k.id],variant);
      }
      while(left[k.id]&&boxes.length<limit){
        const box:Box={load:[],weight:0,volume:0};
        const n=fill(box,k,left[k.id],variant);
        if(!n)break;
        boxes.push(box);left[k.id]-=n;
      }
    }
    if(boxes.some(box=>!box.load.length))return;
    let count=0,volume=0,moment=0;
    for(const {load} of boxes){
      count+=load.length;
      for(const p of load)moment+=(2*p.z+p.height)*items[p.item].weight;
    }
    for(const k of kinds)volume+=(k.cargo.quantity-left[k.id])*k.volume;
    const preferred=kinds.reduce((n,k)=>n+(k.cargo.priority?k.cargo.quantity-left[k.id]:0),0);
    const next=[preferred,goal==='count'?count:volume,-boxes.length,count,volume,-moment];
    const delta=next.findIndex((v,i)=>v!==score?.[i]);
    if(!score||(delta>=0&&next[delta]>score[delta])){
      score=next;
      best={bins:boxes.map(b=>b.load),unplaced:left};
      update?.(best);
      settled=count===eligible&&boxes.length<=lowerBound;
    }
  }
  if(search){
    for(const {ids,variant} of search.alternatives){
      if(settled||search.stop())break;
      const ranks=new Map(ids.map((id,i)=>[id,i]));
      pack((a,b)=>ranks.get(a.id)!-ranks.get(b.id)!,variant,search.anchors);
    }
    return best;
  }
  const large:Order=(a,b)=>b.volume-a.volume;
  const broad:Order=(a,b)=>Number(b.cargo.stackable)-Number(a.cargo.stackable)||b.minBase-a.minBase||large(a,b);
  const priority:Order=goal==='volume'?large:(a,b)=>a.volume-b.volume;
  // Preserve the existing carton solver's wall and layer combinations as
  // an additional starting point for mixed jobs, then fill the actual gaps.
  if(kinds.some(k=>k.cargo.priority))pack(broad,0);
  const cartons=kinds.filter(k=>!k.cargo.footprint);
  if(cartons.length){
    const seed=cartonSolver({...input,items:cartons.map(k=>k.cargo)});
    pack(broad,0,seed.bins.map(load=>load.map(p=>({...p,item:cartons[p.item].id}))));
  }
  pack(broad,0);
  if(hasSides)pack(broad,5);
  if(kinds.length>1&&kinds.some(k=>k.cargo.stackable&&2*k.cargo.height<=bin.height))pack(broad,4);
  pack(priority,0);
  pack((a,b)=>a.cargo.weight-b.cargo.weight||priority(a,b),1);
  pack(broad,1);
  if(eligible<=60){
    pack(broad,2);pack(broad,3);
    // Prefer each admissible extrusion direction in turn, including -Z
    // when the height limit rules out all four sideways directions.
    for(let group=1;group<6&&!settled;group++)
      if(kinds.some(k=>k.shapes.some(s=>s.turn!==undefined&&Math.floor(s.turn/4)===group)))pack(broad,group+5);
    pack((a,b)=>Number(!!b.cargo.footprint)-Number(!!a.cargo.footprint)||b.volume-a.volume,0);
    if(capacity!==Infinity)pack((a,b)=>b.volume/(b.cargo.weight||1)-a.volume/(a.cargo.weight||1),0);
  }
  return best;
}
