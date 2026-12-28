import {outranks,type Placement} from '../solver';
import {binState,cubic,fits,placement,poses,progress,state,supported,type BinState,type State} from './spaces';
import type {Trial} from './contest';

// Largest Area Fit First, with the 3D level-filling variant. A base item
// fixes each level. Prefer exact height fits, then large remaining volume.
export function laff(t:Trial){
  const {input}=t,{items,bin}=input,options=poses(input);
  const publish=progress(t),limit=bin.capacity??Infinity;
  function fill(s:State,b:BinState,variant:number){
    const choose=(floor:number,ceiling?:number)=>{
      let result:Placement|undefined,rank:number[]=[];
      for(const e of b.spaces){
        if(ceiling===undefined?e.z!==floor:e.z<floor||e.z>=ceiling)continue;
        if(t.stopped())return;
        for(let i=0;i<items.length;i++){
          const item=items[i];
          if(!s.left[i]||b.mass+item.weight>limit)continue;
          for(const d of options[i]){
            if(!fits(e,d)||ceiling!==undefined&&e.z+d.height>ceiling)continue;
            const area=d.length*d.width;
            const priority=Number(!!item.priority),volume=cubic(d);
            const corner=variant%2?[-e.x,-e.y]:[-e.y,-e.x];
            const key=ceiling===undefined?
              [priority,area,variant<2?volume:-d.height,...corner]:
              [priority,Number(e.z+d.height===ceiling),variant===3?area:volume,-e.z,...corner];
            if(result&&!outranks(key,rank))continue;
            const p=placement(i,d,e);
            if(!supported(input,b.load,p))continue;
            rank=key;result=p;
          }
        }
      }
      return result;
    };
    let floor=0;
    while(!t.stopped()&&b.spaces.length){
      const next=b.spaces.reduce((n,e)=>e.z>=floor?Math.min(n,e.z):n,Infinity);
      if(!Number.isFinite(next))break;
      const first=choose(next);
      if(!first){floor=next+1;continue;}
      const ceiling=first.z+first.height;
      s.place(b,first);publish(s);
      while(!t.stopped()){
        const p=choose(next,ceiling);
        if(!p)break;
        s.place(b,p);publish(s);
      }
      // Obstacles can split a level into independent columns. In two
      // trials reopen any lower space that can still start another level.
      floor=variant>=2?0:ceiling;
    }
  }
  for(let variant=0;variant<4&&!t.stopped();variant++){
    const s=state(t);
    for(const b of s.bins)fill(s,b,variant);
    while(s.canOpen()&&!t.stopped()){
      const b=binState(input);
      s.bins.push(b);fill(s,b,variant);
      if(!b.load.length){s.bins.pop();break;}
    }
    t.offer(s.plan());
  }
}
