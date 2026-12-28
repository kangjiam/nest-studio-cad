import {describe,expect,it} from 'vitest';
import {readInput,encode,decode,emptyDraft,newCargo,type Draft} from '../src/loading/model';
import {anchorsOf,blankPlan,checkLocks,editPreservingLocks,finishPlan,lockCount,movement,
  newPlacement,park,setLock,unfilled} from '../src/loading/manualPlan';
import {projection} from '../src/loading/render';
import {snapMove} from '../src/loading/snap';
import {solveLoad,type Cargo,type LoadInput,type Placement} from '../src/loading/solver';
import {rearrange,rearrangeBox} from '../src/loading/repack';
import {checkLoadPlan} from '../src/loading/validate';
import {orientPrism} from '../src/loading/prism';
import {irregularExample} from './repackCase';

const bin={length:100,width:80,height:60,capacity:5000,limit:2};
const cube:Cargo={length:20,width:20,height:20,quantity:3,weight:1000,stackable:true,rotation:'fixed'};
const a=(item:number,x=0,y=0,z=0,locked=false):Placement=>({
  item,x,y,z,length:20,width:20,height:20,...(locked?{locked:true}:{}),
});
const job=(...items:Cargo[]):LoadInput=>({items,bin,goal:'count'});

describe('manual placement safeguards',()=>{
  it('moves one instance and refuses to overlap, go outside, or float',()=>{
    const input=job(cube),initial=unfilled(input,[[a(0),a(0,20)]]);
    const move=movement(input,initial,0,1);
    expect(move.issue(a(0,19))?.index).toBe(0);
    expect(move.issue(a(0,20))).toBeUndefined();
    expect(()=>move.commit(a(0,19))).toThrow(/碰撞/);
    expect(()=>move.commit(a(0,-2))).toThrow(/边界/);
    expect(()=>move.commit(a(0,0,61))).toThrow(/边界/);
    expect(()=>move.commit(a(0,0,0,41))).toThrow(/边界/);
    expect(()=>move.commit(a(0,32.75))).toThrow(/整数/);
    expect(()=>move.commit(a(0,50,0,1))).toThrow(/支撑/);
    const {plan}=move.commit(a(0,0,0,20));
    checkLoadPlan(input,plan);
    expect(initial.bins[0][1].x).toBe(20);
    expect(plan.unplaced).toEqual([1]);
    expect(plan.bins[0][1].z).toBe(20);
  });
  it('reorders playback if a box is moved onto a later support',()=>{
    const input=job(cube),initial=unfilled(input,[[a(0),a(0,20)]]);
    const moved=movement(input,initial,0,0).commit(a(0,20,0,20));
    expect(moved.index).toBe(1);
    expect(moved.plan.bins[0][0]).toBe(initial.bins[0][1]);
    expect(()=>movement(input,moved.plan,0,0).commit(a(0,21))).toThrow(/上层/);
    expect(()=>park(input,moved.plan,0,0)).toThrow(/上层/);
  });
  it('checks bin quantity, weight, orientation, available demand and stackability',()=>{
    const input=job({...cube,stackable:false,quantity:1},{...cube,weight:4001},cube);
    const plan=unfilled(input,[[a(0)]]);
    const move=movement(input,plan,0,-1);
    expect(()=>move.commit(a(1,40))).toThrow(/最大载重/);
    expect(()=>move.commit(a(0,40))).toThrow(/全部装入/);
    expect(()=>move.commit({...a(2,40),length:11})).toThrow(/旋转限制/);
    expect(()=>move.commit(a(2,0,0,20))).toThrow(/堆叠/);
    expect(()=>movement(input,plan,2,-1).commit(a(2))).toThrow(/数量/);
    const next=movement(input,plan,1,-1).commit(a(1));
    expect(next.plan.bins).toHaveLength(2);
    expect(next.plan.unplaced).toEqual([0,2,3]);
  });
  it('permits interlocking L profiles at true non-overlapping positions in every extrusion axis',()=>{
    for(const turn of [0,8,16]){
      const shape:Cargo={...cube,rotation:'manual',manualTurn:turn,footprint:[[0,0],[20,0],[20,8],[8,8],[8,20],[0,20]]};
      const pose=orientPrism(shape,turn);
      const part:Cargo={...cube,length:pose.axis==='x'?20:12,width:pose.axis==='y'?20:12,height:pose.axis?12:20};
      const input=job(shape,part);
      const p={...pose,item:0,x:0,y:0,z:0};
      const plan=unfilled(input,[[p]]);
      checkLoadPlan(input,plan);
      const q=newPlacement(input,1)!;
      const move=movement(input,plan,0,-1);
      const seat={...q,x:turn===8?0:8,y:turn===16?0:8,z:turn===8?8:0};
      const {plan:filled}=move.commit(seat);
      checkLoadPlan(input,filled);
      const clash={...q,x:0,y:0,z:0};
      expect(move.issue(clash)?.message).toMatch(/碰撞/);
    }
  });
  it('handles one-sided support of a side-turned section with an actual ledge',()=>{
    const shape:Cargo={...cube,rotation:'manual',manualTurn:8,footprint:[[0,0],[20,0],[20,8],[8,8],[8,20],[0,20]]};
    const input=job(shape,{...cube,length:20,width:12,height:12});
    const p=newPlacement(input,0)!;
    const move=movement(input,unfilled(input,[[p]]),0,-1);
    const q={...newPlacement(input,1)!,y:8,z:8};
    expect(move.levels).toContain(8);
    checkLoadPlan(input,move.commit(q).plan);
    expect(()=>move.commit({...q,y:9})).toThrow(/支撑/);
    expect(()=>move.commit({...q,y:7})).toThrow(/碰撞/);
  });
});

describe('magnetic positioning and projection',()=>{
  it('snaps to walls and adjacent faces while honouring Alt and zoom',()=>{
    const input=job(cube),move=movement(input,unfilled(input,[[a(0,40)]]),0,-1);
    const trySnap=(value:number,enabled=true,s=1)=>snapMove(bin,move,a(0,value,2),['x','y'],s,enabled,false);
    expect(trySnap(3).p).toMatchObject({x:0,y:0});
    expect(trySnap(18).p.x).toBe(20);
    expect(trySnap(59).p.x).toBe(60);
    expect(trySnap(79).p.x).toBe(80);
    expect(trySnap(18,false).p).toMatchObject({x:18,y:2});
    expect(trySnap(18,true,10).p.x).toBe(18);
  });
  it('does not pull a legal fit in a real recess into a colliding wall',()=>{
    const input=job({...cube,footprint:[[0,0],[20,0],[20,8],[4,8],[4,20],[0,20]]},
      {...cube,length:10,width:12});
    const plan=unfilled(input,[[newPlacement(input,0)!]]);
    const move=movement(input,plan,0,-1);
    const raw={...newPlacement(input,1)!,x:4,y:8};
    const preview=snapMove(bin,move,raw,['x','y'],1,true,true);
    expect(preview.issue).toBeUndefined();
    expect(preview.p).toEqual(raw);
    checkLoadPlan(input,move.commit(preview.p).plan);
    expect(rearrangeBox({...input,bin:{...bin,length:20,width:20,height:20},items:input.items.map(item=>({...item,quantity:1}))},
      {bins:[[{...plan.bins[0][0],locked:true}]],unplaced:[0,1]},0).plan.unplaced).toEqual([0,0]);
  });
  it('auto-seats on a supported top, never on a blocked face or in empty space',()=>{
    const settle=(allowed:boolean)=>{const input=job({...cube,stackable:allowed});
      const move=movement(input,unfilled(input,[[a(0)]]),0,-1);
      return snapMove(bin,move,a(0,1),['x','y'],1,true,true);};
    expect(settle(true)).toMatchObject({p:{x:0,y:0,z:20}});
    expect(settle(false).issue?.message).toMatch(/碰撞/);
    const input=job(cube),move=movement(input,unfilled(input,[[a(0)]]),0,-1);
    expect(snapMove(bin,move,a(0,0,0,18),['x','z'],1,true,false).p.z).toBe(20);
  });
  it.each([[0,Math.PI/2],[0,0],[Math.PI/2,0],[-.48,.48],[3.55,.24],[1.35,.03]])('inverts the editing plane at %d/%d with zoom and pan',(yaw,pitch)=>{
    const view={yaw,pitch,dx:-14,dy:54,zoom:1.63};
    const s=projection(bin,view,783,509);
    const expected={x:0,y:0,z:0};
    expected[s.axes[0]]=36;expected[s.axes[1]]=13;
    const o=s.project(4,7,11),p=s.project(4+expected.x,7+expected.y,11+expected.z);
    const result=s.translate(p[0]-o[0],p[1]-o[1]);
    for(const axis of ['x','y','z'] as const)expect(result[axis]).toBeCloseTo(expected[axis],8);
  });
});

describe('position locks and rearrangement',()=>{
  it('protects the full chain below an upper lock, not adjacent cargo',()=>{
    const input=job({...cube,quantity:4}),base=a(0),mid=a(0,0,0,20),top=a(0,0,0,40,true);
    const plan=unfilled(input,[[base,mid,top,a(0,20)]]);
    expect(anchorsOf(plan.bins[0])).toEqual([base,mid,top]);
    expect(()=>park(input,plan,0,1)).toThrow(/承托/);
    expect(()=>park(input,plan,0,2)).toThrow(/解锁/);
    expect(()=>movement(input,plan,0,2).commit(a(0,40))).toThrow(/锁定/);
    const saved=park(input,plan,0);
    expect(saved.bins[0]).toEqual([base,mid,top]);
    const next=rearrangeBox(input,saved,0).plan;
    checkLocks(plan,next);
    checkLoadPlan(input,next);
    expect(next.unplaced).toEqual([0]);
    expect(lockCount(next)).toBe(1);
    const free=setLock(next,0,-1,false);
    expect(lockCount(free)).toBe(0);
    expect(park(input,free,0)).toEqual(blankPlan(input));
    expect(()=>checkLocks(next,free)).toThrow(/锁定/);
  });
  it('locks a whole box without changing another and protects reserved bin numbers',()=>{
    const input=job(cube);
    const original=unfilled(input,[[a(0)],[a(0),a(0,20)]]);
    const locked=setLock(original,1,-1,true);
    expect(lockCount(original)).toBe(0);
    expect(lockCount(locked)).toBe(2);
    const gap=park(input,locked,0);
    expect(()=>finishPlan(input,gap)).toThrow(/空箱/);
    expect(finishPlan(input,setLock(gap,1,-1,false)).bins).toHaveLength(1);
    expect(finishPlan(input,movement(input,gap,0,-1).commit(a(0,40)).plan).bins[1]).toBe(locked.bins[1]);
  });
  it('keeps other boxes byte-for-byte intact and remaps missing item numbers',()=>{
    const input=job({...cube,quantity:2},{...cube,quantity:4});
    const plan=unfilled(input,[[a(1,0,0,0,true)],[a(0,60,0,0,true),a(0,40)]]);
    const result=rearrangeBox(input,plan,0);
    expect(result.improved).toBe(true);
    expect(result.plan.bins[1]).toBe(plan.bins[1]);
    expect(result.plan.bins[0].every(p=>p.item===1)).toBe(true);
    expect(result.plan.unplaced).toEqual([0,0]);
    expect(plan.unplaced).toEqual([0,3]);
    checkLocks(plan,result.plan);
    checkLoadPlan(input,result.plan);
    expect(()=>rearrangeBox(input,plan,2)).toThrow(/箱号/);
  });
  it('honours priorities on a limited floor while leaving all locked instances in place',()=>{
    const input=job({...cube,quantity:2},{...cube,priority:true,quantity:1});
    input.bin={...bin,length:40,width:20,height:20,limit:1};
    const plan=unfilled(input,[[a(0,20,0,0,true),a(0)]]);
    const result=rearrangeBox(input,plan,0).plan;
    checkLocks(plan,result);
    expect(result.unplaced).toEqual([1,0]);
    expect(rearrangeBox(input,setLock(plan,0,-1,true),0).improved).toBe(false);
    expect(rearrangeBox(input,blankPlan(input),0).plan.unplaced).toEqual([1,0]);
  });
  it('locks a side-turned irregular shape and recovers all 55 other pieces',()=>{
    const draft=irregularExample(),input=readInput(draft);
    const initial=solveLoad(input);
    expect(initial.unplaced).toEqual([0,0,0,0,0,1]);
    const loose=park(input,initial,0);
    const p=newPlacement(input,5)!;
    expect(p).toMatchObject({length:473,width:550,height:429,turn:18});
    const locked=setLock(movement(input,loose,0,-1).commit(p).plan,0,0,true);
    const restored=decode(encode({draft,plan:locked})).plan!;
    expect(restored).toEqual(locked);
    const next=rearrangeBox(input,restored,0).plan;
    checkLoadPlan(input,next);
    checkLocks(locked,next);
    expect(next.bins[0]).toHaveLength(56);
    expect(next.unplaced).toEqual([0,0,0,0,0,0]);
    const again=rearrange(input,next).plan;
    checkLoadPlan(input,again);
    checkLocks(locked,again);
  },20000);
});

function editable(){
  const draft:Draft={...emptyDraft(),items:['A','B'].map(name=>({...newCargo(),name,
    length:'20',width:'20',height:'20',quantity:'1',weight:'1',rotation:'fixed' as const}))};
  const plan=unfilled(readInput(draft),[[a(0),a(1,20,0,0,true)]]);
  return {draft,plan};
}
describe('saving a locked project and editing its parameters',()=>{
  it('round-trips carton locks and rejects a forged lock field',()=>{
    const job=editable(),json=encode(job);
    expect(decode(json)).toEqual(job);
    expect(()=>decode(json.replace('"locked":true','"locked":"no"'))).toThrow();
  });
  it('preserves positions on compatible parameter changes, even after a partially typed value',()=>{
    const job=editable(),{draft}=job;
    const partial=editPreservingLocks(job,{...draft,bin:{...draft.bin,length:''}});
    expect(partial.hold?.plan).toBe(job.plan);
    const blocked=editPreservingLocks(partial,{...draft,bin:{...draft.bin,length:'30'}});
    expect(blocked.hold?.warning).toContain('锁定');
    const more=editPreservingLocks(blocked,{...draft,items:[draft.items[0],{...draft.items[1],quantity:'4'}]});
    expect(more.plan?.unplaced).toEqual([0,3]);
    expect(more.plan?.bins).toEqual(job.plan.bins);
    expect(more.hold).toBeUndefined();
    const inserted=editPreservingLocks(more,{...more.draft,items:[{...draft.items[0],name:'C'},...more.draft.items]});
    expect(inserted.plan?.bins[0][1]).toMatchObject({item:2,x:20,locked:true});
  });
  it('never transfers a lock to a different row after a deletion or replacement',()=>{
    const job=editable(),{draft}=job;
    const freeRemoved=editPreservingLocks(job,{...draft,items:draft.items.slice(1)});
    expect(freeRemoved.plan?.bins[0]).toEqual([a(0,20,0,0,true)]);
    const lockedRemoved=editPreservingLocks(job,{...draft,items:draft.items.slice(0,1)});
    expect(lockedRemoved.hold).toBeDefined();
    expect(editPreservingLocks(lockedRemoved,{...draft}).hold).toBeDefined();
    const imported={...draft,items:draft.items.map(row=>({...row}))};
    expect(editPreservingLocks(job,imported,true).hold).toBeDefined();
    expect(editPreservingLocks({draft,plan:setLock(job.plan,0,1,false)},imported)).toEqual({draft:imported});
  });
});
