import {expect,it} from 'vitest';
import {blockedContact,bodiesOverlap,supportIssue,supportLevels} from '../src/loading/sideContact';
import {orientPrism,type Footprint} from '../src/loading/prism';
import type {Cargo,Placement} from '../src/loading/solver';

const at=(props:Partial<Placement>={}):Placement=>({
  item:0,x:0,y:0,z:0,length:100,width:100,height:100,...props
});
const items:Cargo[]=[true,false].map(stackable=>({
  length:100,width:100,height:100,weight:1,quantity:1,rotation:'free',stackable
}));
const elbow:Footprint=[[0,0],[100,0],[100,30],[25,30],[25,100],[0,100]];
const channel:Footprint=[[0,0],[100,0],[100,20],[20,20],[20,80],[100,80],[100,100],[0,100]];
function check(a:Placement,b:Placement,expected:boolean){
  expect(bodiesOverlap(a,b)).toBe(expected);
  expect(bodiesOverlap(b,a)).toBe(expected);
}

it('keeps the gap between disconnected spans when two perpendicular sweeps meet',()=>{
  const a=at({axis:'x',length:30,footprint:channel});
  const b=at({axis:'y',y:20,z:20,length:30,width:20,height:60,footprint:[[0,0],[30,0],[0,60]]});
  check(a,b,false);
  check(a,{...b,y:19},true);
  check(a,{...b,z:19},true);
  check(a,{...b,z:21},true);
  check(a,{...b,x:30},false);
});

it('clips both sloping profiles and excludes zero-volume corner contact',()=>{
  const tri:Footprint=[[0,0],[100,0],[0,100]];
  const a=at({axis:'x',footprint:tri,length:20,x:50});
  const b=at({axis:'y',footprint:[[0,0],[100,100],[0,100]],width:20,y:50});
  check(a,b,false);
  check({...a,x:29},{...b,y:71},false);
  check(a,{...b,y:49},true);
  check(a,{...b,y:51},false);
  check(a,{...b,y:50,footprint:[[0,0],[100,99.99],[100,100],[0,100]]},true);
});

it('handles XY, YZ and XZ sections, including parallel slopes and a carton inside a recess',()=>{
  for(const axis of [undefined,'x','y'] as const){
    const a=at({axis,footprint:[[0,0],[100,0],[0,100]]});
    const b=at({axis,footprint:[[100,100],[0,100],[100,0]]});
    check(a,b,false);
    check(a,{...b,footprint:[[100,100],[0,99.5],[100,0]]},true);
    const recess=at({axis,footprint:elbow});
    const carton=at({x:25,y:30,z:30,length:40,width:40,height:40});
    check(recess,carton,false);
    check(recess,{...carton,x:24,y:24},true);
  }
});

it('respects a vertical prism recess for either horizontal sweep',()=>{
  const a=at({footprint:elbow});
  const b=at({x:25,y:30,length:40,width:40,height:30,footprint:[[0,0],[40,0],[40,30]]});
  for(const axis of ['x','y'] as const){
    check(a,{...b,axis},false);
    check(a,{...b,axis,x:24},true);
    check(a,{...b,axis,y:29},true);
  }
});

it('matches occupied unit cells for all 24 by 24 orientations of two concave prisms',()=>{
  const part={length:5,width:4,height:2,footprint:[[0,0],[5,0],[5,1],[1,1],[1,3],[5,3],[5,4],[0,4]] as Footprint};
  const poses=Array.from({length:24},(_,turn)=>at(orientPrism(part,turn)));
  const cells=poses.map(p=>{
    const set=new Set<number>();
    // Every vertex lies on the unit grid. The middle of each cell
    // is strictly inside or outside, determined by a horizontal ray.
    for(let x=0;x<p.length;x++)for(let y=0;y<p.width;y++)for(let z=0;z<p.height;z++){
      const u=p.axis==='x'?y:x, v=p.axis?z:y;
      let occupied=false;
      p.footprint!.forEach(([a,b],i,ring)=>{
        const [,d]=ring[(i+1)%ring.length];
        if(a>u&&(b>v)!==(d>v))occupied=!occupied;
      });
      if(occupied)set.add(x*10000+y*100+z);
    }
    return set;
  });
  for(const [i,a] of poses.entries())for(const [j,b] of poses.entries()){
    const x=(i+j)%4,y=(2*i+j)%4,z=(i+2*j)%4;
    const expected=[...cells[j]].some(k=>cells[i].has(k+x*10000+y*100+z));
    check(a,{...b,x,y,z},expected);
  }
});

it('uses only up-facing horizontal ledges at integer heights, in either winding',()=>{
  for(const footprint of [elbow,[...elbow].reverse()]){
    const base=at({axis:'x',footprint,z:10});
    const box=at({y:25,z:40,width:75});
    expect(supportLevels(base)).toEqual([40,110]);
    check(base,box,false);
    expect(supportIssue(box,[base],items)).toBeUndefined();
    expect(supportIssue(box,[{...base,item:1}],items)).toBe('blocked');
    expect(supportIssue({...box,z:41},[base],items)).toBe('unsupported');
    expect(supportIssue({...box,z:110},[base],items)).toBe('unsupported');
    expect(supportIssue({...box,width:76},[base],items)).toBe('unsupported');
  }
  expect(supportLevels(at({axis:'y',footprint:channel}))).toEqual([20,100]);
  expect(supportLevels(at({axis:'y',footprint:[[0,0],[100,0],[100,29.9],[25,29.9],[25,100],[0,100]]}))).toEqual([100]);
  expect(supportLevels(at({footprint:elbow,z:7}))).toEqual([107]);
});

it('requires all actual feet to be supported but allows a gap beneath an arch',()=>{
  const arch=at({axis:'y',z:15,footprint:[[0,0],[20,0],[20,70],[80,70],[80,0],[100,0],[100,100],[0,100]]});
  const left=at({length:20,height:15}),right={...left,x:80};
  const middle=at({x:20,height:15,length:60,item:1});
  expect(supportIssue(arch,[left,middle,right],items)).toBeUndefined();
  expect(supportIssue(arch,[left],items)).toBe('unsupported');
  expect(supportIssue(arch,[left,{...right,item:1}],items)).toBe('blocked');
  expect(supportIssue(arch,[left,{...right,x:81}],items)).toBe('unsupported');
});

it('rejects point and line support above the floor, and ignores sloping tops',()=>{
  const tip=at({axis:'x',footprint:[[0,100],[50,0],[100,100]]});
  expect(supportIssue(tip,[],items)).toBeUndefined();
  expect(supportIssue({...tip,z:100},[at()],items)).toBe('unsupported');
  const roof=at({axis:'y',footprint:[[0,0],[100,0],[50,100]]});
  expect(supportLevels(roof)).toEqual([]);
  expect(supportIssue(at({z:100}),[roof],items)).toBe('unsupported');
});

it('clips upright bases against a combination of side and upright support faces',()=>{
  const p=at({z:100,footprint:elbow});
  const q=at({axis:'y',footprint:elbow});
  const r=at({x:25,length:75,width:30});
  expect(supportIssue(p,[q,r],items)).toBeUndefined();
  expect(supportIssue(p,[q,{...r,width:29}],items)).toBe('unsupported');
  expect(supportIssue(p,[at({footprint:elbow})],items)).toBeUndefined();
  expect(supportIssue(p,[at({footprint:elbow,item:1})],items)).toBe('blocked');
});

it('finds a forbidden contact under an arch even when both objects sit on the floor',()=>{
  const arch=at({axis:'y',footprint:[[0,0],[20,0],[20,70],[80,70],[80,0],[100,0],[100,100],[0,100]]});
  const box=at({item:1,x:20,height:70,length:60});
  check(arch,box,false);
  expect(blockedContact(arch,box)).toBe(true);
  expect(blockedContact(box,arch)).toBe(false);
  expect(blockedContact(arch,{...box,height:69})).toBe(false);
  expect(blockedContact(arch,{...box,y:100})).toBe(false);
  expect(blockedContact(arch,{...box,footprint:[[0,0],[60,0],[60,100]]})).toBe(true);
  expect(blockedContact(at({z:100}),arch)).toBe(true);
  expect(blockedContact(at({z:70}),box)).toBe(true);
});

it('checks fractional interior shelves without adding fractional loading levels',()=>{
  const arch=at({axis:'y',footprint:[[0,0],[20,0],[20,70.1],[100,70.1],[100,100],[0,100]]});
  const stair=at({axis:'y',x:40,z:20,footprint:[[0,0],[80,0],[80,100],[60,100],[60,50.1],[0,50.1]],length:80});
  check(arch,stair,false);
  expect(supportLevels(stair)).toEqual([120]);
  expect(blockedContact(arch,stair)).toBe(true);
  expect(blockedContact(arch,{...stair,z:19})).toBe(false);
  const rotated=at({axis:'x',x:20,y:40,z:20,length:60,footprint:stair.footprint,width:80});
  check(arch,rotated,false);
  expect(blockedContact(arch,rotated)).toBe(true);
  expect(blockedContact(arch,{...rotated,x:100,length:20})).toBe(false);
});
