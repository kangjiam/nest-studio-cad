// Browser adapter for the replaceable libnest2d NFP / FirstFit WebAssembly module.
// Internal coordinates are integral; input and output lengths are in millimetres.
import {hull,rotate,angles,box,area} from './polygons.js';

const distance=(a,b)=>Math.abs(((a-b)%360+540)%360-180);
function options(p,ring,width){
  const free=p.rotations.kind==='continuous';
  const candidates=free?new Set([0,90,180,270,...angles(ring).slice(0,32).flatMap(({deg})=>[deg,(deg+90)%360])]):p.rotations.degrees;
  const valid=[];
  for(const deg of candidates){
    const {w,h}=box(rotate(ring,deg));
    if(h<=width+1e-8)valid.push({w:Math.round(w*1e9),deg:(deg+360)%360});
  }
  if(!valid.length)throw Error('零件 '+(Number(p.id)+1)+' 在允许的方向下均超过材料幅宽。');
  const base=valid.sort((a,b)=>a.w-b.w||a.deg-b.deg)[0].deg;
  return {base,offsets:free?[0,90,180,270]:valid.map(v=>(v.deg+360-base)%360)};
}

export function buildInput(job){
  const {materialWidthMm:width,clearanceMm:clearance}=job.settings;
  let allowed,longest=0,total=0;
  const groups=job.parts.map(p=>{
    const ring=hull(p.outer).reverse();
    const {base,offsets}=options(p,ring,width);
    allowed=allowed?allowed.filter(a=>offsets.some(b=>distance(a,b)<1e-8)):offsets;
    const rotated=rotate(ring,base);
    const {w,h}=box(rotated);
    longest=Math.max(longest,Math.hypot(w,h));
    total+=p.quantity*(area(ring)+(w+h+clearance)*clearance);
    return {p,ring,base,rotated};
  });
  const offsets=[...new Set([0,...allowed.map(a=>Math.round(a*1e9)/1e9%360)])].sort((a,b)=>a-b);
  const length=Math.min(100000,Math.max(longest*1.2+2*clearance,1.65*total/width));
  const scale=Math.max(1000,Math.min(100000,Math.floor(5e8/Math.max(length,width,1))));
  const gap=Math.ceil(clearance*scale)+64;
  const data=[0,Math.ceil(length*scale)+gap+8,Math.floor(width*scale),gap,offsets.length,...offsets.map(a=>a*Math.PI/180)];
  const copies=[];
  for(const {p,base,ring,rotated} of groups){
    const raw=hull(rotated.map(([x,y])=>[Math.round(x*scale),Math.round(y*scale)])).reverse();
    data[2]=Math.max(data[2],box(raw).h+gap+8);
    for(let copyIndex=0;copyIndex<p.quantity;copyIndex++){
      copies.push({p,ring,copyIndex,base});
      data.push(raw.length);
      for(const [x,y] of raw)data.push(x,y);
    }
  }
  data[0]=copies.length;
  return {data,copies,scale,gap,width};
}

export function readPlacements({copies,scale,gap,width},raw){
  const bins=new Map();
  copies.forEach(({p,ring,copyIndex,base},i)=>{
    const [bin,x,y,a]=raw.subarray(4*i,4*i+4);
    if(bin<0||![bin,x,y,a].every(Number.isFinite))throw Error('未能放下全部零件，请延长计算时间或检查幅宽。');
    let angleDeg=(base+a*180/Math.PI+360)%360;
    if(p.rotations.kind==='discrete'){
      const d=p.rotations.degrees.find(b=>distance(b,angleDeg)<1e-6);
      if(d===undefined)throw Error('排样方向超出允许范围。');
      angleDeg=d;
    }
    const xMm=x/scale,yMm=y/scale;
    const b=box(rotate(ring,angleDeg));
    if(!bins.has(bin))bins.set(bin,[]);
    bins.get(bin).push({placement:{partId:p.id,copyIndex,xMm,yMm,angleDeg},
      x0:b.x0+xMm,x1:b.x1+xMm,y0:b.y0+yMm,y1:b.y1+yMm});
  });
  const placements=[];
  let right=0;
  for(const key of [...bins.keys()].sort((a,b)=>a-b)){
    const row=bins.get(key);
    const left=Math.min(...row.map(q=>q.x0)),low=Math.min(...row.map(q=>q.y0));
    if(Math.max(...row.map(q=>q.y1))-low>width+16/scale)throw Error('排样结果超出材料幅宽。');
    const shift=right-left+(placements.length?gap/scale:0);
    for(const {placement:q,y1} of row){
      q.xMm+=shift;q.yMm-=low+Math.max(0,y1-low-width);placements.push(q);
    }
    right=Math.max(...row.map(q=>q.x1))+shift;
  }
  if(!(right>0&&right<=100000))throw Error('排样长度超出允许范围。');
  return {placements,usedLengthMm:right};
}

export async function loadLibnest(){
  const url=new URL('../engines/libnest2d.mjs',self.location.href);
  const {default:create}=await import(/* @vite-ignore */ url.href);
  const mod=await create();
  return (job,send)=>nest(mod,job,send);
}
function nest(mod,job,send){
  const args=buildInput(job);
  const ptr=mod._malloc(args.data.length*8);
  if(!ptr)throw Error('无法分配排样内存，请减少零件数量。');
  try{
    mod.HEAPF64.set(args.data,ptr/8);
    const status=mod._nest_sheet(ptr,args.data.length,job.settings.timeLimitSeconds*1000);
    if(status===-2)throw Error('求解时间不足，请延长计算时限。');
    if(status<0)throw Error('排样引擎无法处理该轮廓，请检查材料和间距。');
    send(readPlacements(args,mod.HEAPF64.subarray(ptr/8,ptr/8+args.copies.length*4)));
  }finally{mod._free(ptr);}
}
