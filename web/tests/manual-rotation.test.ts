import {expect,it} from 'vitest';
import {axesText,quarterTurn,rotationLabel,withRotation,type Axis} from '../src/loading/orientation';
import {prismVolume,orientPrism} from '../src/loading/prism';
import {endRings,type Point3} from '../src/loading/prismMesh';
import {checkLoadPlan,placedAxes} from '../src/loading/validate';
import {solveLoad,type Cargo,type LoadInput} from '../src/loading/solver';
import {cargoTableCsv,loadListCsv,parseCargoTable,type CargoRow} from '../src/loading/csv';
import {decode,encode,editCargo,emptyDraft,readInput} from '../src/loading/model';

const shape:CargoRow={name:'带缺口',length:'120',width:'80',height:'30',quantity:'2',
  weight:'1.5',stackable:true,rotation:'manual',manualTurn:0,
  footprint:[[0,0],[120,0],[120,30],[40,30],[40,80],[0,80]]};
const axes:Axis[]=['X','Y','Z'];
const draft=(manualTurn:number)=>({...emptyDraft(),items:[{...shape,manualTurn}]});
const sample=readInput(draft(0)).items[0];
const cloud=(turn:number)=>endRings(orientPrism(sample,turn),0,0,0).flat();

it('composes each button about the world axis and matches all rotated 3D vertices',()=>{
  const seen=new Set([0]);
  for(const t of seen){
    for(const axis of axes){
      const next=quarterTurn(t,axis);
      seen.add(next);
      const {length:l,width:w,height:h}=orientPrism(sample,t);
      const expected=cloud(t).map(([x,y,z]):Point3=>
        axis==='X'?[x,h-z,y]:axis==='Y'?[z,y,l-x]:[w-y,x,z]);
      expect(cloud(next).sort()).toEqual(expected.sort());
      expect(quarterTurn(quarterTurn(quarterTurn(next,axis),axis),axis)).toBe(t);
    }
  }
  expect(seen.size).toBe(24);
  expect(axes.map(a=>axesText(quarterTurn(0,a)))).toEqual([
    '长+X 宽+Z 高-Y','长-Z 宽+Y 高+X','长+Y 宽-X 高+Z',
  ]);
  expect(quarterTurn(quarterTurn(0,'X'),'Y')).not.toBe(quarterTurn(quarterTurn(0,'Y'),'X'));
});

it('loads every copy in exactly the specified pose and restores all 24 poses in JSON and CSV',()=>{
  const labels=new Set<string>();
  for(let turn=0;turn<24;turn++){
    const d=draft(turn),input=readInput(d),item=input.items[0];
    const plan=solveLoad(input);
    checkLoadPlan(input,plan);
    expect(plan.unplaced).toEqual([0]);
    expect(plan.bins.flat()).toHaveLength(2);
    for(const p of plan.bins.flat()){
      expect(p).toMatchObject(orientPrism(item,turn));
      expect(prismVolume(p)).toBe(168000);
      expect(placedAxes(item,p)).toBe(axesText(turn));
    }
    const label=rotationLabel(item);
    labels.add(label);
    expect(loadListCsv(input,plan,['带缺口'])).toContain(label);
    expect(decode(encode({draft:d,plan}))).toEqual({draft:d,plan});
    expect(parseCargoTable(cargoTableCsv(d.items))).toEqual(d.items);
  }
  expect(labels.size).toBe(24);
});

it('does not substitute a pose that fits, even if all manual copies are left over',()=>{
  const input=readInput(draft(quarterTurn(0,'X')));
  input.bin={length:30,width:80,height:120,capacity:null,limit:1};
  expect(solveLoad(input)).toEqual({bins:[],unplaced:[2]});
  input.items[0].manualTurn=quarterTurn(0,'Y');
  const plan=solveLoad(input);
  expect(plan.unplaced).toEqual([1]);
  expect(plan.bins[0][0]).toMatchObject({length:30,width:80,height:120,axis:'x',turn:11});
  checkLoadPlan(input,plan);
  input.items[0].manualTurn=9; // equal extents but the notch is on the opposite side
  expect(()=>checkLoadPlan(input,plan)).toThrow(/朝向/);
  expect(placedAxes(input.items[0],plan.bins[0][0])).toBeUndefined();
});

it('honors orientation when matching a step to a non-stackable insert',()=>{
  const box:Cargo={length:30,width:80,height:50,weight:1,quantity:1,rotation:'fixed',stackable:false};
  const input:LoadInput={bin:{length:30,width:120,height:80,capacity:null,limit:1},goal:'volume',
    items:[{...sample,quantity:1,manualTurn:8},box]};
  const plan=solveLoad(input);
  expect(plan.unplaced).toEqual([0,0]);
  expect(plan.bins[0].find(p=>p.item===1)?.z).toBe(30);
  checkLoadPlan(input,plan);
  input.items[0].manualTurn=12;
  const blocked=solveLoad(input);
  expect(blocked.unplaced).toEqual([0,1]);
  checkLoadPlan(input,blocked);
});

it('rejects missing, conflicting and forged locks without losing unrelated settings on edit',()=>{
  for(const turn of [undefined,null,1.5,-1,24,'3']){
    const d=draft(1);
    (d.items[0] as any).manualTurn=turn;
    expect(()=>readInput(d)).toThrow();
    expect(()=>decode(encode({draft:d}),true)).toThrow();
  }
  const d=draft(20);
  const changed=editCargo(d.items[0],'length','240');
  expect(changed).toMatchObject({manualTurn:20,length:'240',rotation:'manual'});
  expect(editCargo(changed,'rotation','upright')).not.toHaveProperty('manualTurn');
  expect(withRotation(changed,'free')).not.toHaveProperty('manualTurn');
  const box={...changed,footprint:undefined};
  expect(()=>readInput({...d,items:[box]})).toThrow();
  expect(()=>solveLoad({...readInput(d),items:[{...sample,footprint:undefined}]})).toThrow();
  expect(()=>parseCargoTable(cargoTableCsv([box]))).toThrow();
  expect(()=>parseCargoTable(cargoTableCsv(d.items).replace('高-Y','高+Y'))).toThrow();
  const raw=JSON.parse(encode({draft:d,plan:solveLoad(readInput(d))}));
  raw.plan.bins[0][0].turn=22;
  expect(()=>decode(JSON.stringify(raw))).toThrow();
  raw.draft.items[0].rotation='free';
  expect(()=>decode(JSON.stringify(raw))).toThrow();
});
