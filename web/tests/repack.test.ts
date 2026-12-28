import {expect,it,describe} from 'vitest';
import {rearrange} from '../src/loading/repack';
import {solveLoad,type Cargo,type LoadInput,type LoadPlan,type Placement} from '../src/loading/solver';
import {checkLoadPlan} from '../src/loading/validate';
import {diagnose,probe,finding,remaining,rooms} from '../src/loading/diagnosis';
import {sectionAt,sectionRings,vacantCells} from '../src/loading/space';
import {readInput,metrics,encode,decode,example,editCargo} from '../src/loading/model';
import {prismVolume,orientPrism} from '../src/loading/prism';
import {directions} from '../src/loading/directions';
import {cargoTableCsv,parseCargoTable,loadListCsv} from '../src/loading/csv';
import {bodiesOverlap} from '../src/loading/sideContact';
import {irregularExample} from './repackCase';

const bin={length:10,width:10,height:10,limit:1,capacity:10000};
const box:Cargo={length:10,width:10,height:10,weight:1000,quantity:1,stackable:true,rotation:'fixed'};
const half:Cargo={...box,length:5};
const triangle:Cargo={...box,footprint:[[0,0],[10,0],[0,10]]};
const job=(...items:Cargo[]):LoadInput=>({items,bin,goal:'count'});
const place=(i:number,cargo:Cargo,over:Partial<Placement>={}):Placement=>({
  item:i,x:0,y:0,z:0,...directions(cargo,bin)[0],...over,
});
const left=(input:LoadInput,bins:Placement[][]):LoadPlan=>{
  const unplaced=input.items.map(p=>p.quantity);
  for(const p of bins.flat())unplaced[p.item]--;
  const plan={bins,unplaced};
  checkLoadPlan(input,plan);
  return plan;
};
const attempt=(input:LoadInput,plan:LoadPlan,id:number)=>{
  const {feasible,shapes,pose}=diagnose(input,plan,id);
  const test=probe(input,plan,id,shapes,feasible);
  return {test,reason:finding(test,pose).code};
};

describe('priority and whole-order search',()=>{
  it('replans 55/56 as a single validated full container while respecting the signed manual pose',()=>{
    const input=readInput(irregularExample());
    const current=solveLoad(input),copy=structuredClone(current);
    expect(current.unplaced).toEqual([0,0,0,0,0,1]);
    expect(remaining(input,current.bins[0])).toMatchObject({space:714000000,mass:603000});
    const fail=attempt(input,current,5);
    expect(fail.reason).toBe('geometry');
    expect(fail.test.collision).toBeGreaterThan(0);
    const updates:number[]=[];
    const {plan,attempts,improved}=rearrange(input,current,s=>updates.push(s.count));
    expect(updates[0]).toBe(55);
    expect(attempts).toBeGreaterThan(1);
    expect(current).toEqual(copy);
    expect(improved).toBe(true);
    expect(plan.unplaced).toEqual([0,0,0,0,0,0]);
    expect(plan.bins).toHaveLength(1);
    expect(plan.bins[0].find(p=>p.item===5)).toMatchObject({turn:18,axis:'y',z:0,length:473,width:550,height:429});
    expect(metrics(input,plan.bins[0])).toMatchObject({count:56,weight:695000,utilization:'84.01%'});
    checkLoadPlan(input,plan);
    expect(decode(encode({draft:irregularExample(),plan})).plan).toEqual(plan);
  },18000);
  it.each(['count','volume'] as const)('prioritizes flagged cartons before %s even at a cost in count or volume',goal=>{
    const demand=job({...half,quantity:2},{...box,length:7,priority:true});
    demand.goal=goal;
    const old=left(demand,[[place(0,half),place(0,half,{x:5})]]);
    expect(solveLoad(demand).unplaced).toEqual([2,0]);
    const result=rearrange(demand,old);
    expect(result.plan.unplaced).toEqual([2,0]);
    expect(result.improved).toBe(true);
    checkLoadPlan(demand,result.plan);
    expect(old.unplaced).toEqual([0,1]);
  });
  it('chooses irregular priority cargo over a feasible carton seed',()=>{
    const demand=job(box,{...triangle,priority:true,rotation:'manual',manualTurn:0});
    demand.goal='volume';
    const plan=solveLoad(demand);
    checkLoadPlan(demand,plan);
    expect(plan.unplaced).toEqual([1,0]);
    expect(plan.bins[0][0].turn).toBe(0);
  });
  it('keeps feasible ordinary pieces when a priority item cannot be loaded',()=>{
    const demand=job({...box,weight:10001,priority:true},box);
    const plan=solveLoad(demand);
    expect(plan.unplaced).toEqual([1,0]);
    expect(rearrange(demand,plan)).toMatchObject({plan,improved:false});
  });
  it('allows the priority box to be placed on its required support',()=>{
    const high={...box,height:5,stackable:false,priority:true};
    const demand=job(high,{...high,priority:false,stackable:true});
    const plan=solveLoad(demand);
    expect(plan.bins[0].map(p=>p.item)).toEqual([1,0]);
    checkLoadPlan(demand,plan);
  });
  it('compacts an existing fleet and keeps optimal plans intact',()=>{
    const input={...job({...half,quantity:2}),bin:{...bin,limit:null}};
    const plan=left(input,[[place(0,half)],[place(0,half)]]);
    const result=rearrange(input,plan);
    expect(result.plan.bins).toHaveLength(1);
    expect(result.improved).toBe(true);
    expect(rearrange(input,result.plan).improved).toBe(false);
  });
  it('loads another piece into a contour notch without treating the occupied bounding box as solid',()=>{
    const cut:Cargo={...box,footprint:[[0,0],[10,0],[10,4],[4,4],[4,10],[0,10]]};
    const input=job(cut,{...box,length:6,width:6});
    const plan=left(input,[[place(0,cut)]]);
    expect(attempt(input,plan,1).test.seat?.placement).toMatchObject({x:4,y:4,z:0});
    const result=rearrange(input,plan);
    expect(result.plan.unplaced).toEqual([0,0]);
    checkLoadPlan(input,result.plan);
  });
});

describe('per-item reasons',()=>{
  it('distinguishes oversize, locked pose and single-piece excess weight',()=>{
    const c={...triangle,rotation:'manual' as const,manualTurn:18,height:5};
    const input={...job(c,{...box,length:25},{...box,weight:10001}),bin:{...bin,height:5}};
    const plan=left(input,[]);
    expect(diagnose(input,plan,0).reasons[0].code).toBe('direction');
    expect(diagnose(input,plan,1).reasons[0].code).toBe('size');
    expect(diagnose(input,plan,2).reasons.map(r=>r.code)).toContain('weight');
    expect(rearrange(input,plan).plan.unplaced).toEqual([1,1,1]);
  });
  it('checks capacity and volume per bin instead of summing different containers',()=>{
    const heavy={...half,weight:9900};
    const input={...job(heavy,box,half),bin:{...bin,limit:2}};
    const plan=left(input,[[place(0,heavy)],[place(1,box)]]);
    expect(diagnose(input,plan,2).reasons[0].code).toBe('mixed');
    expect(rooms(input,plan)).toEqual([{index:0,mass:100,space:500},{index:1,mass:9000,space:0}]);
    const one=job(heavy,half);
    expect(diagnose(one,left(one,[[place(0,heavy)]]),1).reasons[0].code).toBe('capacity');
    const full=job(box,half);
    expect(diagnose(full,left(full,[[place(0,box)]]),1).reasons[0].code).toBe('volume');
  });
  it('can add a bin, subject to quantity and per-bin weight limits',()=>{
    const input={...job({...box,quantity:2}),bin:{...bin,limit:2}};
    const plan=left(input,[[place(0,box)]]);
    expect(diagnose(input,plan,0).reasons[0].code).toBe('available');
    const result=rearrange(input,plan);
    expect(result.plan.bins).toHaveLength(2);
    checkLoadPlan(input,result.plan);
  });
  it.each([false,true])('distinguishes no-stack from insufficient support (stackable=%s)',stackable=>{
    const foot={...half,height:4,stackable};
    const input=job(foot,{...box,height:4});
    const plan=left(input,[[place(0,foot)]]);
    expect(attempt(input,plan,1).reason).toBe(stackable?'support':'blocked');
    const {shapes,feasible}=diagnose(input,plan,1);
    expect(probe(input,plan,1,shapes,feasible,1).capped).toBe(true);
  });
});

describe('3D free volumes and true horizontal cuts',()=>{
  it('partitions the container into disjoint clear cells without losing volume at a partial step',()=>{
    const input=readInput(example()),plan=solveLoad(input);
    for(const k of [0,1,4,12,35,55]){
      const load=plan.bins[0].slice(0,k),free=vacantCells(input.bin,load);
      expect(free.reduce((s,c)=>s+prismVolume(c),0)).toBe(remaining(input,load).space);
      for(const [i,c] of free.entries()){
        expect(Math.min(c.x,c.y,c.z)).toBeGreaterThanOrEqual(0);
        expect(c.x+c.length).toBeLessThanOrEqual(input.bin.length);
        expect(c.y+c.width).toBeLessThanOrEqual(input.bin.width);
        expect(c.z+c.height).toBeLessThanOrEqual(input.bin.height);
        const p={...c,item:0};
        for(const q of load)expect(bodiesOverlap(p,q)).toBe(false);
        for(const q of free.slice(0,i))expect(bodiesOverlap(p,{...q,item:0})).toBe(false);
      }
    }
  });
  it('accounts for interlocking profiles and the half-open top boundary',()=>{
    const p=place(0,triangle);
    const q=place(0,triangle,orientPrism(triangle,2));
    expect(vacantCells(bin,[p])).toHaveLength(0);
    expect(sectionAt(bin,[p],0).free).toBe(50);
    expect(sectionAt(bin,[p,q],5).free).toBe(0);
    expect(sectionAt(bin,[p],10).free).toBe(100);
    expect(remaining(job(triangle),[p]).space).toBe(500);
  });
  it.each(['x','y'] as const)('draws both arms and the recess of a profile swept along %s',axis=>{
    const p:Placement={item:0,x:0,y:0,z:0,length:10,width:10,height:10,axis,
      footprint:[[0,0],[10,0],[10,10],[7,10],[7,2],[3,2],[3,10],[0,10]]};
    expect(sectionRings(p,1)).toHaveLength(1);
    expect(sectionRings(p,2)).toHaveLength(2);
    expect(sectionAt(bin,[p],8).free).toBe(40);
    expect(prismVolume(p)).toBe(680);
  });
  it('matches clipped section areas for all 24 signed rotations of a triangular prism',()=>{
    for(let turn=0;turn<24;turn++){
      const p={...orientPrism(triangle,turn),item:0,x:0,y:0,z:0};
      let sum=0;
      for(let z=.5;z<10;z++)sum+=100-sectionAt(bin,[p],z).free;
      expect(sum).toBeCloseTo(prismVolume(p));
    }
  });
});

describe('priority interchange',()=>{
  it('round trips a ten-column mixed table and the compact file with manual orientation',()=>{
    const draft=irregularExample();
    draft.items[5]=editCargo(draft.items[5],'priority',true);
    const csv=cargoTableCsv(draft.items);
    expect(csv).toContain('底面轮廓(mm),优先装载');
    expect(parseCargoTable(csv)).toEqual(draft.items);
    expect(parseCargoTable(cargoTableCsv(example().items,true))).toEqual(example().items);
    const input=readInput(draft),plan=solveLoad(input);
    const file=encode({draft,plan});
    expect(decode(file)).toEqual({draft,plan});
    expect(loadListCsv(input,plan,draft.items.map(p=>p.name))).toContain('优先装载');
    expect(editCargo(draft.items[5],'priority',false)).toEqual(irregularExample().items[5]);
  });
  it('rejects malformed flags and accepts old jobs',()=>{
    expect(()=>parseCargoTable('长,宽,高,数量,优先装载\n1,1,1,2,也许')).toThrow(/优先装载/);
    const raw=JSON.parse(encode({draft:example()}));
    expect(decode(JSON.stringify(raw))).toEqual({draft:example()});
    raw.draft.items[1].priority='false';
    expect(()=>decode(JSON.stringify(raw),true)).toThrow();
    expect(()=>readInput(raw.draft)).toThrow(/优先装载/);
    const input=job({...box,priority:1 as unknown as boolean});
    expect(()=>checkLoadPlan(input,{bins:[],unplaced:[1]})).toThrow(/优先装载/);
  });
});
