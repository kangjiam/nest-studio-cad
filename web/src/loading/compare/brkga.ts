import {outranks,type Placement} from '../solver';
import {binState,fits,placement,poses,progress,state,supported,type BinState} from './spaces';
import {prismVolume} from '../prism';
import type {Trial} from './contest';

type Genome={keys:Float64Array;fitness:number[]};

// Biased random-key genetic algorithm. The first half of each chromosome
// orders copies, the second picks among the feasible rotations at its EMS.
export function brkga(t:Trial){
  const {input}=t,{bin,items}=input,options=poses(input),publish=progress(t);
  const ids=t.initial.unplaced.flatMap((n,i)=>options[i].length&&items[i].weight<=(bin.capacity??Infinity)?
    Array<number>(n).fill(i):[]);
  const n=ids.length;
  if(!n){t.offer(t.initial);return;}
  let seed=0x34751b;
  const random=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296);
  const keys=()=>Float64Array.from({length:2*n},random);
  const volume=items.map(prismVolume);
  const lower=Math.max(1,t.initial.bins.length,
    Math.ceil(items.reduce((v,c,i)=>v+volume[i]*c.quantity,0)/prismVolume(bin)),
    Math.ceil(items.reduce((v,c)=>v+c.weight*c.quantity,0)/(bin.capacity??Infinity)));

  function decode(b:BinState,item:number,key:number){
    if(b.mass+items[item].weight>(bin.capacity??Infinity))return;
    let best=-1,choices:Placement[]=[];
    for(const space of b.spaces){
      const possible:Placement[]=[];
      let distance=-1;
      for(const d of options[item]){
        if(!fits(space,d))continue;
        const p=placement(item,d,space);
        if(!supported(input,b.load,p))continue;
        // DFTRC-2: favour the deepest feasible empty maximal space by
        // distance from the opposite corner after placing an orientation.
        distance=Math.max(distance,(bin.length-p.x-p.length)**2+
          (bin.width-p.y-p.width)**2+(bin.height-p.z-p.height)**2);
        possible.push(p);
      }
      if(distance>best){best=distance;choices=possible;}
    }
    if(choices.length)return choices[Math.floor(key*choices.length)];
  }

  let complete=false;
  function evaluate(genes:Float64Array):Genome{
    const s=state(t);
    const order=ids.map((_,i)=>i).sort((a,b)=>genes[a]-genes[b]);
    for(const k of order){
      if(t.stopped())break;
      const item=ids[k];
      let placed=false;
      for(const b of s.bins){
        const p=decode(b,item,genes[n+k]);
        if(!p)continue;
        s.place(b,p);placed=true;break;
      }
      if(!placed&&s.canOpen()){
        const b=binState(input);
        const p=decode(b,item,genes[n+k]);
        if(p){s.place(b,p);s.bins.push(b);placed=true;}
      }
      if(placed)publish(s);
    }
    const result=s.plan(),grade=t.grade(result);
    if(grade.bins<=lower&&result.unplaced.every(v=>v===0))complete=true;
    t.offer(result);
    const lightest=Math.min(...result.bins.map(b=>b.reduce((v,p)=>v+volume[p.item],0)));
    return {keys:genes,fitness:[...grade.rank,-lightest]};
  }

  const count=Math.max(12,Math.min(54,Math.floor(4000/n)));
  const elite=Math.ceil(count*.2),immigrants=Math.max(1,Math.floor(count*.15));
  let pool:Genome[]=[];
  const byVolume=ids.map((_,i)=>i).sort((a,b)=>volume[ids[b]]-volume[ids[a]]);
  for(let i=0;i<count&&!t.stopped();i++){
    const genes=keys();
    if(i<4){
      byVolume.forEach((k,j)=>{genes[k]=i%2?(n-j)/n:j/n;if(i<2)genes[k+n]=0;});
    }
    pool.push(evaluate(genes));
    if(complete&&i>=3)return;
  }
  for(let round=0;round<120&&!t.stopped()&&!complete;round++){
    pool.sort((a,b)=>outranks(a.fitness,b.fitness)?-1:outranks(b.fitness,a.fitness)?1:0);
    const next=pool.slice(0,elite);
    while(next.length<count&&!t.stopped()){
      const genes=keys();
      if(next.length>=elite+immigrants){
        const a=pool[Math.floor(random()*elite)].keys;
        const b=pool[elite+Math.floor(random()*(count-elite))].keys;
        for(let i=0;i<genes.length;i++)genes[i]=random()<.72?a[i]:b[i];
      }
      next.push(evaluate(genes));
    }
    pool=next;
  }
}
