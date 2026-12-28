import {expect, it} from 'vitest';
import {orientPrism, prismVolume} from '../src/loading/prism';
import {solveLoad, type Cargo, type LoadInput} from '../src/loading/solver';
import {checkLoadPlan, placedAxes} from '../src/loading/validate';

const part:Cargo={length:120,width:80,height:30,weight:1250,quantity:1,rotation:'free',stackable:true,
  footprint:[[0,0],[120,0],[120,30],[40,30],[40,80],[0,80]]};
function job(length:number,width:number,height:number,items=[part]):LoadInput{
  return {items,goal:'count',bin:{length,width,height,limit:1,capacity:null}};
}
function run(input:LoadInput){
  const copy=structuredClone(input),result=solveLoad(input);
  checkLoadPlan(copy,structuredClone(result));
  expect(input).toEqual(copy);
  return result;
}

it('all 24 poses preserve a right-handed frame, solid volume and the declared section',()=>{
  const seen=new Set<string>();
  for(let turn=0;turn<24;turn++){
    const s=orientPrism(part,turn);
    const [o,a,b]=s.footprint;
    // Original first two edges run 120 along X and 30 along Y.
    const det=((a[0]-o[0])*(b[1]-a[1])-(a[1]-o[1])*(b[0]-a[0]))/(120*30);
    const heading=Math.floor(turn/4)%2?-1:1;
    expect(det*heading*(s.axis==='y'?-1:1)).toBe(1);
    expect(prismVolume(s)).toBe(168000);
    expect(placedAxes(part,s)).toBeTruthy();
    seen.add(JSON.stringify([s.axis,s.footprint]));
    checkLoadPlan(job(120,120,120),{bins:[[{...s,item:0,x:0,y:0,z:0}]],unplaced:[0]});
  }
  expect(seen.size).toBe(24);
});

it('allows both side axes and either original horizontal dimension as the new height',()=>{
  for(const [x,y,h,axis] of [[30,120,80,'x'],[30,80,120,'x'],[120,30,80,'y'],[80,30,120,'y']] as const){
    for(const rotation of ['fixed','upright'] as const)
      expect(run(job(x,y,h,[{...part,rotation}])).unplaced).toEqual([1]);
    const plan=run(job(x,y,h));
    expect(plan.unplaced).toEqual([0]);
    expect(plan.bins[0][0]).toMatchObject({axis,length:x,width:y,height:h});
    const p=plan.bins[0][0];
    expect(()=>checkLoadPlan(job(x,y,h),{...plan,bins:[[{...p,axis:axis==='x'?'y':'x'}]]})).toThrow();
    expect(()=>checkLoadPlan(job(x,y,h,[{...part,rotation:'upright'}]),plan)).toThrow();
  }
});

it('prefers the full edge of a triangular profile to placing its tip down',()=>{
  const wedge:Cargo={...part,footprint:[[45,0],[120,80],[0,80]]};
  const p=run(job(30,120,80,[wedge])).bins[0][0];
  expect(p.axis).toBe('x');
  expect(p.footprint?.filter(([,z])=>z===0)).toHaveLength(2);
});

it('tries side poses even when one upright part fits and respects payload limits',()=>{
  const multiple={...part,quantity:4,stackable:false};
  const input=job(120,120,80,[multiple]);
  expect(run(job(120,120,80,[{...multiple,rotation:'upright'}])).unplaced[0]).toBeGreaterThan(0);
  const plan=run(input);
  expect(plan.unplaced).toEqual([0]);
  expect(plan.bins[0].some(p=>p.axis)).toBe(true);
  input.bin.capacity=2500;
  expect(run(input).unplaced).toEqual([2]);
  input.bin.limit=2;
  expect(run(input).bins.map(box=>box.length)).toEqual([2,2]);
});

it('packs a carton in the side notch with positive-volume bounds overlap',()=>{
  const carton:Cargo={length:30,width:80,height:50,rotation:'fixed',weight:500,quantity:1,stackable:true};
  const input=job(30,120,80,[part,carton]);
  const plan=run(input);
  expect(plan.unplaced).toEqual([0,0]);
  expect(plan.bins[0].reduce((sum,p)=>sum+prismVolume(p),0)).toBe(30*120*80);
  const changed=structuredClone(plan);
  const small=changed.bins[0].find(p=>p.item===1)!;
  small.y=20;
  expect(()=>checkLoadPlan(input,changed)).toThrow();
});

it('enforces the no-stacking flag under a side overhang regardless of cargo order',()=>{
  const carton:Cargo={length:30,width:80,height:50,quantity:1,weight:0,rotation:'fixed',stackable:false};
  const input=job(30,120,80,[part,carton]);
  const bridge={...orientPrism(part,12),item:0,x:0,y:0,z:0};
  const box={item:1,x:0,y:40,z:0,length:30,width:80,height:50};
  for(const load of [[bridge,box],[box,bridge]]){
    const data={bins:[load],unplaced:[0,0]};
    expect(()=>checkLoadPlan(input,data)).toThrow(/禁止堆叠/);
    checkLoadPlan(job(30,120,80,[part,{...carton,stackable:true}]),data);
  }
  // A different pose with the carton on top of a low step remains legal.
  const plan=run(input);
  expect(plan.unplaced).toEqual([0,0]);
  expect(plan.bins[0].find(p=>p.item===1)?.z).toBe(30);
});
