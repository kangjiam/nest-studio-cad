import {directions,type Direction} from '../directions';
import {blockedContact,supportIssue} from '../sideContact';
import type {LoadInput,LoadPlan,Placement,Size} from '../solver';
import type {Contest,Trial} from './contest';

export type Corner={x:number;y:number;z:number};
export type Space=Corner&{right:number;back:number;top:number};
export type BinState={load:Placement[];mass:number;spaces:Space[]};
export const room=(s:Space):Size=>({length:s.right-s.x,width:s.back-s.y,height:s.top-s.z});
export const cubic=(a:Size)=>a.length*a.width*a.height;
export const spaceVolume=(s:Space)=>(s.right-s.x)*(s.back-s.y)*(s.top-s.z);
export const fits=(s:Space,d:Size)=>s.x+d.length<=s.right&&s.y+d.width<=s.back&&s.z+d.height<=s.top;
const contains=(a:Space,b:Space)=>a.x<=b.x&&a.y<=b.y&&a.z<=b.z&&a.right>=b.right&&a.back>=b.back&&a.top>=b.top;
export const overlap=(a:Corner&Size,b:Corner&Size)=>a.x<b.x+b.length&&b.x<a.x+a.length&&
  a.y<b.y+b.width&&b.y<a.y+a.width&&a.z<b.z+b.height&&b.z<a.z+a.height;

// Difference process for empty maximal spaces (EMS). Six slabs are needed
// when an existing locked object starts away from the lower corner.
export function subtract(spaces:Space[],p:Corner&Size,minSide=1):Space[]{
  const right=p.x+p.length,back=p.y+p.width,top=p.z+p.height;
  const kept:Space[]=[],parts:Space[]=[];
  for(const s of spaces){
    if(s.x>=right||s.y>=back||s.z>=top||p.x>=s.right||p.y>=s.back||p.z>=s.top){kept.push(s);continue;}
    if(p.x-s.x>=minSide)parts.push({...s,right:p.x});
    if(s.right-right>=minSide)parts.push({...s,x:right});
    if(p.y-s.y>=minSide)parts.push({...s,back:p.y});
    if(s.back-back>=minSide)parts.push({...s,y:back});
    if(p.z-s.z>=minSide)parts.push({...s,top:p.z});
    if(s.top-top>=minSide)parts.push({...s,z:top});
  }
  // A new slab is a subset of a removed box; it cannot contain a retained
  // maximal box. Visit large slabs first so no new box needs to be removed.
  parts.sort((a,b)=>spaceVolume(b)-spaceVolume(a));
  for(const s of parts)if(!kept.some(other=>contains(other,s)))kept.push(s);
  return kept;
}

export function binState(input:LoadInput,load:Placement[]=[]):BinState{
  const {length,width,height}=input.bin;
  let spaces=[{x:0,y:0,z:0,right:length,back:width,top:height}];
  let mass=0;
  for(const p of load){spaces=subtract(spaces,p);mass+=input.items[p.item].weight;}
  return {load:load.slice(),spaces,mass};
}

// The five rectangular methods reserve a bounding box. Map each allowed
// dimension permutation back to its actual signed pose before validation.
export function poses(input:LoadInput){
  return input.items.map(item=>{
    const seen=new Set<string>();
    return directions(item,input.bin).filter(p=>{
      const key=[p.length,p.width,p.height].join('/');
      if(seen.has(key))return false;
      seen.add(key);
      return true;
    });
  });
}
export function supported(input:LoadInput,load:Placement[],p:Placement){
  if(p.z&&supportIssue(p,load,input.items))return false;
  // This also covers an insertion beneath a pre-existing locked placement.
  for(const q of load){
    if(!input.items[q.item].stackable&&blockedContact(p,q))return false;
    if(!input.items[p.item].stackable&&blockedContact(q,p))return false;
  }
  return true;
}
export const placement=(item:number,d:Direction,where:Corner):Placement=>
  ({item,...d,x:where.x,y:where.y,z:where.z});

export function state({input,initial}:Contest){
  const bins=initial.bins.map(load=>binState(input,load));
  const left=initial.unplaced.slice();
  const minSide=Math.min(...input.items.map(c=>Math.min(c.length,c.width,c.height)));
  const canOpen=()=>bins.length<(input.bin.limit??Infinity)&&left.some(q=>q>0);
  function place(b:BinState,p:Placement){
    b.spaces=subtract(b.spaces,p,minSide);
    b.mass+=input.items[p.item].weight;b.load.push(p);left[p.item]--;
  }
  const plan=():LoadPlan=>({bins:bins.map(b=>b.load.slice()),unplaced:left.slice()});
  return {bins,left,canOpen,place,plan};
}
export type State=ReturnType<typeof state>;

export function progress(t:Trial){
  let last=0;
  return (s:State)=>{
    const now=performance.now();
    if(last&&now-last<115)return;
    last=now||1;
    if(s.bins.length&&s.bins[s.bins.length-1].load.length)t.offer(s.plan());
  };
}
