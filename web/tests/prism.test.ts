import {expect,it} from 'vitest';
import {checkFootprint,footprintArea,rotateFootprint,type Footprint} from '../src/loading/prism';
import {solveLoad,type Cargo,type LoadInput,type Placement} from '../src/loading/solver';
import {checkLoadPlan,placedAxes} from '../src/loading/validate';

const L:Footprint=[[0,0],[100,0],[100,50],[50,50],[50,100],[0,100]];
const cargo=(updates:Partial<Cargo>={}):Cargo=>({
  length:100,width:100,height:10,weight:100,quantity:1,rotation:'upright',stackable:true,...updates
});
const elbow=(updates:Partial<Cargo>={})=>cargo({footprint:L,...updates});
const small=(updates:Partial<Cargo>={})=>cargo({length:50,width:50,...updates});
function job(items:Cargo[],updates:Partial<LoadInput['bin']>={},goal:LoadInput['goal']='count'):LoadInput{
  return {items,bin:{length:100,width:100,height:10,limit:1,capacity:null,...updates},goal};
}
function solve(input:LoadInput){
  const copy=structuredClone(input);
  const plan=solveLoad(input);
  checkLoadPlan(copy,structuredClone(plan));
  expect(input).toEqual(copy);
  return plan;
}

it('interlocks opposing elbows in the width of one and a half bounds',()=>{
  const input=job([elbow({quantity:2})],{length:150});
  const plan=solve(input);
  expect(plan.unplaced).toEqual([0]);
  expect(plan.bins[0].map(p=>p.turn)).toEqual([0,2]);
  expect(plan.bins[0].map(p=>p.x)).toEqual([0,50]);
  expect(placedAxes(input.items[0],plan.bins[0][1])).toContain('180');
  expect(solve(job([elbow({quantity:2,rotation:'fixed'})],{length:150})).unplaced).toEqual([1]);
});

it('fits a rectangular carton in a non-corner concavity, not across either lip',()=>{
  const U:Footprint=[[0,0],[100,0],[100,100],[75,100],[75,50],[25,50],[25,100],[0,100]];
  const input=job([elbow({footprint:U,rotation:'fixed'}),small()]);
  const plan=solve(input);
  expect(plan.unplaced).toEqual([0,0]);
  const p=plan.bins[0].find(e=>e.item===1)!;
  expect([p.x,p.y,p.z]).toEqual([25,50,0]);
  p.x--;
  expect(()=>checkLoadPlan(input,plan)).toThrow(/重叠/);
});

it('shares a sloping edge and retains sub-mm coordinates when turned',()=>{
  const triangle:Footprint=[[0,0],[100,0],[0,100]];
  expect(solve(job([elbow({quantity:2,footprint:triangle})])).unplaced).toEqual([0]);
  const part=elbow({width:65,footprint:[[0,0],[100,0],[100,35.6],[61.4,65],[0,65]]});
  const plan=solve(job([part],{length:65,width:100}));
  const p=plan.bins[0][0];
  expect(p.turn).toBe(1);
  expect(p.footprint).toEqual(rotateFootprint(part,1));
  expect(footprintArea(p.footprint!)).toBeCloseTo(footprintArea(part.footprint!),6);
});

it('requires complete support using the real footprints and allows a flush composite top',()=>{
  const lid=cargo({stackable:false});
  const full=job([elbow(),small(),lid],{height:20});
  const plan=solve(full);
  expect(plan.unplaced).toEqual([0,0,0]);
  const l=plan.bins[0].find(p=>p.item===0)!;
  const slab=plan.bins[0].find(p=>p.item===2)!;
  expect(slab.z).toBe(10);
  expect(()=>checkLoadPlan(full,{bins:[[l,slab]],unplaced:[0,1,0]})).toThrow(/完整支撑/);
  full.items[1].stackable=false;
  expect(()=>checkLoadPlan(full,plan)).toThrow(/禁止堆叠/);
  expect(solve(job([elbow({quantity:2})],{height:20})).unplaced).toEqual([0]);
  expect(solve(job([elbow({quantity:2,stackable:false})],{height:20})).unplaced).toEqual([1]);
});

it('rejects altered rings, misreported orientation and extraneous geometry on cartons',()=>{
  const data=job([elbow({rotation:'fixed'}),small()]);
  const plan=solve(data);
  const tamper=(fn:(p:Placement)=>void,id=0)=>{
    const changed=structuredClone(plan);
    fn(changed.bins[0].find(q=>q.item===id)!);
    expect(()=>checkLoadPlan(data,changed)).toThrow();
  };
  tamper(p=>{p.footprint![3][0]+=1});
  tamper(p=>{delete p.footprint});
  tamper(p=>{p.turn=3;p.footprint=rotateFootprint(data.items[0],3)});
  tamper(p=>{p.turn=2},1);
  tamper(p=>{p.footprint=L},1);
  expect(solve(job([elbow({rotation:'free'})])).unplaced).toEqual([0]);
  expect(()=>checkFootprint([[0,0],[10,10],[0,10],[10,0]],10,10)).toThrow();
  expect(()=>checkFootprint([...L,L[0]],100,100)).toThrow();
  expect(()=>checkFootprint(L,90,100)).toThrow();
  expect(()=>checkFootprint([[0,0],[1,0],[0,NaN]],1,1)).toThrow();
  expect(()=>checkFootprint([...L].reverse(),100,100)).not.toThrow();
});

it('keeps weight, bin limits, rotation freedoms and the selected count/volume objective',()=>{
  const mixed=[elbow(),small({quantity:2,rotation:'free'})];
  expect(solve(job(mixed,{capacity:100})).bins[0]).toHaveLength(1);
  expect(solve(job(mixed,{capacity:100,limit:null})).bins).toHaveLength(3);
  const input=job([elbow({weight:200}),small({quantity:2})],{capacity:200});
  expect(solve(input).unplaced).toEqual([1,0]);
  input.goal='volume';
  expect(solve(input).unplaced).toEqual([0,2]);
  const smallAngle=elbow({footprint:[[0,0],[100,0],[0,100]]});
  expect(solve(job([smallAngle,cargo({width:70})],{},'volume')).unplaced).toEqual([1,0]);
});

it('handles a large repeated set and is deterministic across runs',()=>{
  const input=job([elbow({quantity:1000})],{length:1000,width:1000,height:100,limit:1});
  const a=solve(input);
  expect(a.bins[0]).toHaveLength(1000);
  const smallInput=job([elbow({quantity:12}),small({quantity:10})],{length:240,width:235,height:40,limit:2});
  expect(solve(smallInput)).toEqual(solve(smallInput));
});
