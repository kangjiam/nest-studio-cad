import {outranks,type Placement} from '../solver';
import {binState,placement,poses,progress,state,supported,type BinState,type State} from './spaces';
import type {Trial} from './contest';

type Segment={lo:number;hi:number;depth:number};

// EB-AFIT adapted to an upright container. Try both horizontal pallet axes
// and the permissible candidate layer thicknesses. World Z stays vertical
// so a change of search frame cannot overturn a fixed or no-stack item.
export function ebafit(t:Trial){
  const {input}=t,{bin,items}=input,options=poses(input),notify=progress(t);
  const capacity=bin.capacity??Infinity;
  function thicknesses(left:number[],headroom:number){
    const feasible=options.map((choices,i)=>left[i]?choices.filter(d=>d.height<=headroom):[]);
    const heights=Array.from(new Set(feasible.flat().map(d=>d.height)));
    const penalty=(h:number)=>feasible.reduce((cost,row,i)=>{
      if(!row.length)return cost;
      return cost+left[i]*Math.min(...row.map(d=>Math.abs(h-d.height)));
    },0);
    return heights.map(h=>({h,cost:penalty(h)})).sort((a,b)=>a.cost-b.cost||a.h-b.h).map(r=>r.h);
  }
  function fill(s:State,b:BinState,swap:boolean,firstHeight:number){
    const across=swap?'width':'length',along=swap?'length':'width';
    const width=bin[across],depth=bin[along];
    function layer(base:number,height:number,far:number,allowGrowth:boolean){
      const ceiling=bin.height-base;
      const oldHeight=height;
      let extraDepth=0;
      const skyline:Segment[]=[{lo:0,hi:width,depth:0}];
      function advance(lo:number,hi:number,y:number){
        const updated:Segment[]=[];
        const append=(seg:Segment)=>{
          const last=updated[updated.length-1];
          if(last&&last.depth===seg.depth)last.hi=seg.hi;else updated.push(seg);
        };
        for(const seg of skyline){
          if(seg.hi<=lo||seg.lo>=hi||y<=seg.depth){append(seg);continue;}
          if(seg.lo<lo)append({lo:seg.lo,hi:lo,depth:seg.depth});
          append({lo:Math.max(lo,seg.lo),hi:Math.min(hi,seg.hi),depth:y});
          if(seg.hi>hi)append({lo:hi,hi:seg.hi,depth:seg.depth});
        }
        skyline.splice(0,skyline.length,...updated);
      }
      // Existing towers cast a conservative shadow on this layer.
      for(const p of b.load){
        if(p.z+p.height<=base)continue;
        const x=swap?p.y:p.x,y=swap?p.x:p.y;
        if(y<far)advance(x,x+p[across],Math.min(far,y+p[along]));
      }
      while(!t.stopped()&&s.left.some(n=>n)){
        let n=0;
        for(let i=1;i<skyline.length;i++)if(skyline[i].depth<skyline[n].depth)n=i;
        const gap=skyline[n],span=gap.hi-gap.lo,y=gap.depth;
        if(y>=far)break;
        const before=skyline[n-1]?.depth??far,after=skyline[n+1]?.depth??far;
        const targetDepth=Math.min(before,after)-y;
        let selected:{p:Placement;x:number;rank:number[]}|undefined;
        for(let i=0;i<items.length;i++){
          if(!s.left[i]||b.mass+items[i].weight>capacity)continue;
          for(const d of options[i]){
            const w=d[across],l=d[along];
            if(w>span||l>far-y||d.height>ceiling)continue;
            const extra=d.height>height;
            if(extra&&(!allowGrowth||(skyline.length!==1&&height===oldHeight)))continue;
            const rank=[Number(!extra),Number(!!items[i].priority),-Math.abs(height-d.height),
              w-span,-Math.abs(targetDepth-l)];
            if(selected&&!outranks(rank,selected.rank))continue;
            const xs=before<after?[gap.hi-w,gap.lo]:[gap.lo,gap.hi-w];
            for(const x of xs){
              const p=placement(i,d,{x:swap?y:x,y:swap?x:y,z:base});
              if(supported(input,b.load,p)){selected={p,x,rank};break;}
            }
          }
        }
        if(!selected){
          // Level a gap that cannot fit an item, then merge adjacent runs.
          advance(gap.lo,gap.hi,Math.min(before,after));
          continue;
        }
        const {p,x}=selected;
        if(p.height>height){
          if(height===oldHeight)extraDepth=y;
          height=p.height;
        }
        advance(x,x+p[across],y+p[along]);
        s.left[p.item]--;b.mass+=items[p.item].weight;b.load.push(p);notify(s);
      }
      // Returning to the shorter prefix of the old layer is the
      // layer-in-layer step. Do not extend the nested layer a second time.
      if(height>oldHeight&&extraDepth&&!t.stopped())
        layer(base+oldHeight,height-oldHeight,extraDepth,false);
      return height;
    }

    let base=0,first=true;
    while(base<bin.height&&!t.stopped()&&s.left.some(n=>n)){
      const heights=thicknesses(s.left,bin.height-base);
      if(!heights.length)break;
      const start=b.load.length;
      const h=first&&heights.includes(firstHeight)?firstHeight:heights[0];
      first=false;
      const thickness=layer(base,h,depth,true);
      if(b.load.length>start)base+=thickness;
      else base=b.load.reduce((next,p)=>p.z+p.height>base?Math.min(next,p.z+p.height):next,bin.height);
    }
  }
  const candidates=thicknesses(t.initial.unplaced,bin.height);
  for(const h of candidates)for(const swap of [false,true]){
    if(t.stopped())return;
    const s=state(t);
    for(const b of s.bins)fill(s,b,swap,h);
    while(s.canOpen()&&!t.stopped()){
      const b=binState(input);s.bins.push(b);fill(s,b,swap,h);
      if(!b.load.length){s.bins.pop();break;}
    }
    t.offer(s.plan());
  }
  if(!candidates.length)t.offer(t.initial);
}
