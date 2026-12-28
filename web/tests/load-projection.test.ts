import {expect,it,vi} from 'vitest';
import {renderToStaticMarkup} from 'react-dom/server';
import {createElement} from 'react';
import {DxfWriter} from '@tarikjabiri/dxf';
import {drawModel} from '../src/cad/dxfModel';
import {loadingData} from '../src/cad/excelData';
import {projectLoad,type LoadFace} from '../src/loading/loadProjection';
import {LoadDrawing} from '../src/loading/LoadDrawing';
import {orientPrism} from '../src/loading/prism';
import type {Layout} from '../src/loading/Report';
import type {Placement} from '../src/loading/solver';

const elbow:Placement={item:0,x:0,y:0,z:0,length:3,width:3,height:2,turn:0,
  footprint:[[0,0],[3,0],[3,1],[1,1],[1,3],[0,3]]};
const inset:Placement={item:1,x:1,y:1,z:0,length:2,width:2,height:1};
const upper:Placement={...inset,item:2,z:1,height:2,length:1};
const boxes=[elbow,inset,upper];

function inside(x:number,y:number,{points}:LoadFace){
  let hit=false;
  points.forEach(([a,b],i)=>{
    const [c,d]=points[(i+1)%points.length];
    if((b>y)!==(d>y)&&x<a+(c-a)*(y-b)/(d-b))hit=!hit;
  });
  return hit;
}

it('projects the actual re-entrant corner and respects playback progress',()=>{
  const faces:LoadFace[]=[];
  projectLoad(boxes,1,0,Math.PI/2,(x,y)=>[x,y],face=>faces.push(face));
  expect(faces).toHaveLength(1);
  expect(faces[0].points).toEqual(elbow.footprint);
  expect(inside(1.25,1.25,faces[0])).toBe(false);
});

// Independent ray/box reference. The last drawn polygon at each sample must
// be the item visible (and selectable) along that ray.
function checkVisibility(cargo:Placement[],blocks:number[][],step=cargo.length){
  for(const yaw of [0,Math.PI/2,.4,2.2,3.6,5.1])for(const pitch of [0,.42,Math.PI/2]){
    const c=Math.cos(yaw),s=Math.sin(yaw),u=Math.cos(pitch),v=Math.sin(pitch);
    const faces:LoadFace[]=[];
    projectLoad(cargo,step,yaw,pitch,(x,y,z)=>[x*c+y*s,(x*s-y*c)*v-z*u],face=>faces.push(face));
    for(let x=-7.213;x<7.25;x+=.413)for(let y=-8.8;y<7.3;y+=.427){
      const origin=[x*c+y*v*s,x*s-y*v*c,-y*u],dir=[s*u,-c*u,v];
      let nearest=-Infinity,index=-1;
      for(const block of blocks){
        if(block[0]>=step)continue;
        let start=-Infinity,end=Infinity;
        for(let j=0;j<3;j++){
          if(Math.abs(dir[j])<1e-8){
            if(origin[j]<block[1+j]||origin[j]>block[4+j])end=-Infinity;
          }else{
            const a=(block[1+j]-origin[j])/dir[j],b=(block[4+j]-origin[j])/dir[j];
            start=Math.max(start,Math.min(a,b));end=Math.min(end,Math.max(a,b));
          }
        }
        if(start<=end&&end>nearest){nearest=end;index=block[0];}
      }
      const visible=faces.filter(f=>inside(x,y,f)).at(-1);
      if((visible?.index??-1)!==index)throw Error(`yaw ${yaw}, pitch ${pitch} at ${x},${y}: saw ${visible?.index}, expected ${index}`);
    }
  }
}

it('projects interlocking parts in depth order from every quadrant',()=>{
  checkVisibility(boxes,[[0,0,0,0,3,1,2],[0,0,1,0,1,3,2],[1,1,1,0,3,3,1],[2,1,1,1,2,3,3]]);
});

it('preserves visibility and picking inside nested Y, X and Z recesses during playback',()=>{
  const mixed:Placement[]=[
    {item:0,x:0,y:0,z:0,axis:'y',length:5,width:4,height:4,footprint:[[0,0],[5,0],[5,1],[1,1],[1,4],[0,4]]},
    {item:1,x:1,y:0,z:1,axis:'x',length:4,width:4,height:3,footprint:[[0,3],[1,3],[1,1],[4,1],[4,0],[0,0]]},
    {...elbow,item:2,x:1,y:1,z:2},{...inset,item:3,x:2,y:2,z:2},{...upper,item:4,x:2,y:2,z:3}
  ];
  const blocks=[[0,0,0,0,5,4,1],[0,0,0,1,1,4,4],[1,1,0,1,5,4,2],[1,1,0,2,5,1,4],
    [2,1,1,2,4,2,4],[2,1,2,2,2,4,4],[3,2,2,2,4,4,3],[4,2,2,3,3,4,5]];
  checkVisibility(mixed,blocks,2);
  checkVisibility(mixed,blocks);
});

it('shows every rotated sloping section without filling its notch',()=>{
  const item={length:7,width:5,height:3,footprint:[[0,0],[7,0],[3,2],[7,5],[0,5]] as [number,number][]};
  for(let turn=0;turn<24;turn++){
    const p:Placement={...orientPrism(item,turn),x:0,y:0,z:0,item:0};
    const faces:LoadFace[]=[];
    projectLoad([p],1,p.axis==='x'?Math.PI/2:0,p.axis?0:Math.PI/2,(x,y,z)=>
      p.axis==='x'?[y,-z]:p.axis==='y'?[x,-z]:[x,-y],f=>faces.push(f));
    const ring=p.footprint!.map(([x,y])=>[x,-y]);
    let twice=0;
    for(const f of faces)for(let i=0;i<f.points.length;i++){
      const [x,y]=f.points[i],[u,v]=f.points[(i+1)%f.points.length];
      twice+=x*v-y*u;
      if(f.edges?.[i]===false)continue;
      expect(ring.some(([a,b],j)=>{
        const [c,d]=ring[(j+1)%ring.length];
        const on=(r:number,s:number)=>Math.abs((r-a)*(d-b)-(s-b)*(c-a))<1e-7;
        return on(x,y)&&on(u,v);
      })).toBe(true);
    }
    expect(Math.abs(twice)/2).toBeCloseTo(25,7);
  }
});

function job():Layout{
  const p:Placement={...elbow,x:2,y:3,height:3,footprint:[[0,0],[3,0],[3,1],[1,1.5],[1,3],[0,3]]};
  const {length,width,height,footprint}=p;
  return {input:{bin:{length:6,width:7,height:4,limit:1,capacity:null},goal:'count',
      items:[{length,width,height,footprint,rotation:'fixed',quantity:1,weight:4,stackable:true}]},
    plan:{bins:[[p]],unplaced:[0]},labels:['异形支架']};
}

it('draws three CAD edges per footprint vertex and retains fractional volumes in Excel',()=>{
  const layout=job(),dxf=new DxfWriter();
  drawModel(dxf,{mode:'load',layout},()=>{});
  const data=dxf.stringify();
  expect(data.match(/\n8\nMODEL_CARGO\n/g)).toHaveLength(18);
  expect(data.match(/\n8\nMODEL_BIN\n/g)).toHaveLength(12);
  const report=loadingData(layout);
  expect(report.metrics.find(([k])=>k==='装载体积 (m³)')![1]).toBe(16.5/1e9);
  expect(report.metrics.find(([k])=>k==='剩余容积 (m³)')![1]).toBe((6*7*4-16.5)/1e9);
});

it.each([8,20])('exports the actual side section, extrusion, and volume at turn %i',turn=>{
  const layout=job(),item=layout.input.items[0];
  item.rotation='free';item.height=2;
  const p:Placement={...orientPrism(item,turn),x:2,y:3,z:0,item:0};
  layout.plan.bins=[[p]];
  const dxf=new DxfWriter(),lines=vi.spyOn(dxf,'addLine');
  drawModel(dxf,{mode:'load',layout},()=>{});
  const cargo=lines.mock.calls.filter(([, ,opts])=>opts?.layerName==='MODEL_CARGO');
  expect(cargo).toHaveLength(18);
  expect(cargo[11].slice(0,2)).toEqual(turn===8?
    [{x:2,y:4,z:1.5},{x:4,y:4,z:1.5}]:[{x:3,y:3,z:1.5},{x:3,y:5,z:1.5}]);
  const report=loadingData(layout);
  expect(report.tables.find(t=>t.name==='装载明细')!.rows[0].slice(8)).toEqual([
    p.length,p.width,p.height,turn===8?'侧放 +X 0°':'侧放 -Y 0°',.004,11/1e9]);
  const svg=renderToStaticMarkup(createElement(LoadDrawing,{bin:layout.input.bin,boxes:[p]}));
  expect(svg).toContain('整箱装载示意图');
  expect(svg).not.toMatch(/NaN|Infinity/);
  expect(svg.match(/<polygon /g)!.length).toBeGreaterThan(3);
});
