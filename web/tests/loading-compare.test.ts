import {describe,expect,it} from 'vitest';
import {clock,contest,eligible,initialRows,rank,ranked,trial,utilization,type Entry,type Row} from '../src/loading/compare/contest';
import {binState,poses,subtract} from '../src/loading/compare/spaces';
import {readCertificate,packingSolver} from '../src/loading/compare/packingSolver';
import {laff} from '../src/loading/compare/laff';
import {brkga} from '../src/loading/compare/brkga';
import {ebafit} from '../src/loading/compare/ebafit';
import {checkLocks,lockCount,newPlacement,setLock,unfilled} from '../src/loading/manualPlan';
import {checkLoadPlan} from '../src/loading/validate';
import {planGrader,type LoadInput,type LoadPlan,type Placement,type Cargo} from '../src/loading/solver';
import {prismVolume} from '../src/loading/prism';

const bin={length:40,width:40,height:40,capacity:5000,limit:2};
const carton:Cargo={length:20,width:20,height:20,weight:1000,quantity:10,stackable:true,rotation:'fixed'};
const job=(...items:Cargo[]):LoadInput=>({items,bin,goal:'count'});
const cube=(x=0,y=0,z=0,locked=false):Placement=>({item:0,x,y,z,length:20,width:20,height:20,...(locked?{locked:true}:{})});
const example=()=>job(carton);
function runCase(input:LoadInput,runner:typeof laff,plan?:LoadPlan){
  const saved=JSON.stringify({input,plan});
  const batch=contest(input,plan,1);
  let best:Entry|undefined;
  runner(trial(batch,clock()+1000,e=>{
    checkLoadPlan(input,e.plan);
    if(plan)checkLocks(plan,e.plan);
    best=e;
  }));
  expect(JSON.stringify({input,plan})).toBe(saved);
  expect(best).toBeDefined();
  return best!;
}

describe('comparison admission and ranking',()=>{
  it('starts all six methods with no previous unlocked layout, validates the common time cap',()=>{
    const input=example();
    const original=unfilled(input,[[cube(),cube(20)]]);
    expect(contest(input,original,10).initial).toEqual({bins:[],unplaced:[10]});
    expect(initialRows().map(r=>r.id)).toEqual(['nest','box','boxstacks','laff','ebafit','brkga']);
    for(const seconds of [0,-2,1.5,121,Infinity])expect(()=>contest(input,original,seconds)).toThrow(/对比时间/);
  });
  it('retains the locked support chain, box numbering and no unnecessary copies',()=>{
    const input=example();
    const original=unfilled(input,[[cube(),cube(20)],[cube(),cube(20),cube(0,0,20,true)]]);
    const {initial}=contest(input,original,10);
    expect(initial.bins).toEqual([[cube()],[cube(),cube(0,0,20,true)]]);
    expect(initial.unplaced).toEqual([7]);
    checkLocks(original,initial);checkLoadPlan(input,initial);
  });
  it('rejects a changed lock, overlaps, non-improvements and late results',()=>{
    const input=example(),p=unfilled(input,[[cube()]]),locked=setLock(p,0,0,true);
    const batch=contest(input,locked,10);
    const work=trial(batch,clock()+800,()=>{});
    expect(()=>work.offer(p)).toThrow(/锁定/);
    expect(()=>work.offer(unfilled(input,[[cube(0,0,0,true),cube(19)]]))).toThrow(/重叠/);
    expect(work.offer(locked)).toBe(true);
    expect(work.offer(locked)).toBe(false);
    expect(trial(batch,clock()-1,()=>{}).offer(locked)).toBe(false);
  });
  it('compares preferred cargo before volume or count and uses total volume across all boxes',()=>{
    const input=job(carton,{...carton,quantity:1,priority:true});
    const plan=unfilled(input,[[cube()],[{...cube(),item:1}]]);
    const ordinary=unfilled(input,[[cube(),cube(20),cube(20,20)]]);
    const rows=initialRows(),grade=planGrader(input);
    rows[0].entry={score:grade(ordinary),plan:ordinary};
    rows[2].entry=rows[1].entry={score:grade(plan),plan};
    const order=ranked(rows);
    expect(order.map(r=>r.id)).toEqual(['box','boxstacks','nest']);
    expect(rank(rows[1],order)).toBe(1);expect(rank(rows[0],order)).toBe(3);
    expect(utilization(input,grade(plan))).toBeCloseTo(12.5);
    expect(eligible(rows[3])).toBe(false);
  });
  it('honours the selected goal, leaves ties deterministic, never adopts a zero-piece plan',()=>{
    const input=job(carton,{...carton,quantity:1,length:40,width:40});
    const three=unfilled(input,[[cube(),cube(20),cube(0,20)]]);
    const one=unfilled(input,[[{...cube(),item:1,length:40,width:40}]]);
    for(const goal of ['count','volume'] as const){
      const grade=planGrader({...input,goal});
      const rows:Row[]=initialRows().slice(0,3).map((r,i)=>{
        const plan=[three,one,unfilled(input,[])][i];
        return {...r,entry:{plan,score:grade(plan)}};
      });
      expect(ranked(rows)[0].id).toBe(goal==='count'?'nest':'box');
      expect(ranked(rows)).toHaveLength(2);
    }
  });
  it('cuts an internal locked block into six real empty maximal spaces',()=>{
    const s=binState(example()).spaces;
    const rest=subtract(s,{...cube(10,10,10)});
    expect(rest).toHaveLength(6);
    expect(rest.every(r=>r.right<=10||r.back<=10||r.top<=10||r.x>=30||r.y>=30||r.z>=30)).toBe(true);
  });
});

for(const [name,run] of Object.entries({laff,ebafit,brkga}))describe(name,()=>{
  it('handles a full 2x2x2 packing and clip limits',()=>{
    const input=job({...carton,weight:0});
    input.bin={...bin,limit:1};
    const e=runCase(input,run);
    expect(e.score.count).toBe(8);
    expect(utilization(input,e.score)).toBe(100);
    input.items[0].stackable=false;
    expect(runCase(input,run).score.count).toBe(4);
  });
  it('respects bin weight and copies, including multiple containers',()=>{
    const input=job(carton);input.bin={...bin,capacity:2000};
    const e=runCase(input,run);
    expect(e.score).toMatchObject({count:4,bins:2});
    expect(e.plan.unplaced).toEqual([6]);
  });
  it('retains a non-origin position and the signed orientation of a turned profile',()=>{
    const shape:Cargo={...carton,rotation:'manual',manualTurn:18,quantity:1,priority:true,
      footprint:[[0,0],[20,0],[20,8],[8,8],[8,20],[0,20]]};
    const input=job(shape,{...carton,quantity:5});
    const p={...newPlacement(input,0)!,x:20,y:20,locked:true};
    const before=unfilled(input,[[p]]);
    const e=runCase(input,run,before);
    expect(lockCount(e.plan)).toBe(1);
    expect(e.plan.bins[0]).toContainEqual(p);
    expect(e.score.preferred).toBe(1);
    expect(e.score.volume).toBe(prismVolume(shape)+8000*(e.score.count-1));
  });
  it('selects an allowed side orientation, reports no fit for upright and overweight items',()=>{
    const input=job({...carton,quantity:1,height:60,width:30,rotation:'free'});
    input.bin={...bin,length:60};
    expect(runCase(input,run).plan.bins[0][0].length).toBe(60);
    input.items[0].rotation='upright';expect(runCase(input,run).score.count).toBe(0);
    input.items[0].rotation='free';input.items[0].weight=5500;
    expect(runCase(input,run).score.count).toBe(0);
  });
});

describe('PackingSolver certificates',()=>{
  const header='TYPE,ID,COPIES,BIN,STACK,X,Y,Z,LX,LY,LZ,GROUP_ID,ROTATION';
  const pattern='BIN,0,2,0,,0,0,0,40,40,40,,';
  const item=(x:number,y:number,z:number,l=20)=>'ITEM,0,1,0,0,'+[x,y,z,l,20,20,0,0].join(',');
  it('discards bad coordinates and forbidden poses, accounts for COPIES and for STACK records',()=>{
    const csv=[header,pattern,'STACK,0,1,0,0,0,0,0,20,20,40,,',item(0,0,0),item(20.5,0,0),
      item(0,-1,0),item(0,0,0,10),'ITEM,5,1,0,0,0,0,0,20,20,20,0,0'].join('\r\n');
    expect(readCertificate(csv,[0],poses(example()))).toEqual([{copies:2,load:[cube()]}]);
  });
  for(const id of ['box','boxstacks'] as const){
    it(id+' expands repeated bins, rejects overhang, overload, overlap and forbidden stacking',async()=>{
      const input=job({...carton,stackable:false,quantity:4});
      input.bin={...bin,capacity:2000};
      let best:Entry|undefined;
      const t=trial(contest(input,undefined,2),clock()+2000,e=>best=e);
      await packingSolver(t,id,async(mode,request,seconds,emit)=>{
        expect(mode).toBe(id);expect(seconds).toBeGreaterThan(0);
        expect(request).toMatchObject({bin_types:[{maximum_weight:2000}]});
        emit([header,pattern,item(0,0,20),item(0,0,0),item(0,0,0),item(10,0,0),item(20,0,0),item(0,20,0)].join('\n'));
      })();
      expect(best?.plan.bins).toEqual([[cube(),cube(20)],[cube(),cube(20)]]);
      expect(best?.score.count).toBe(4);
      checkLoadPlan(input,best!.plan);
    });
    it(id+' restores an explicitly oriented irregular profile, measures the actual solid',async()=>{
      const input=job({...carton,quantity:1,rotation:'manual',manualTurn:18,footprint:[[0,0],[20,0],[0,20]]});
      let best:Entry|undefined;
      const t=trial(contest(input,undefined,1),clock()+1000,e=>best=e);
      await packingSolver(t,id,async(_mode,request,_seconds,emit)=>{
        expect(request).toMatchObject({item_types:[{rotations:['XYZ']}]});
        emit([header,pattern,item(0,0,0)].join('\n'));
      })();
      expect(best?.plan.bins[0][0]).toEqual(newPlacement(input,0));
      expect(best?.score.volume).toBe(4000);
    });
  }
});
