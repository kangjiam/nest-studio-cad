import polygonClipping from 'polygon-clipping';
import {bounds, normalizeRing} from '../geometry/normalize';
import type {Placement, Size} from './solver';

export type Footprint = [number,number][];

// Compute the area about the first vertex. This avoids subtracting large
// nearly equal coordinates when clipping produces a narrow component.
export function footprintArea(pts:Footprint):number {
  const [x,y]=pts[0];
  let twice=0;
  for(let i=2;i<pts.length;i++){
    const a=pts[i-1], b=pts[i];
    twice+=(a[0]-x)*(b[1]-y)-(a[1]-y)*(b[0]-x);
  }
  return Math.abs(twice)/2;
}

export function checkFootprint(pts:unknown,length:number,width:number):asserts pts is Footprint {
  if(!Array.isArray(pts)||pts.length<3||pts.length>500)
    throw Error('异形底面须有 3 至 500 个顶点。');
  const ring=normalizeRing(pts);
  if(pts.length!==ring.length)throw Error('异形底面含有重复顶点。');
  const [x,y,right,back]=bounds(ring);
  if(!(length>0&&width>0&&Math.max(Math.abs(x),Math.abs(y),Math.abs(right-length),Math.abs(back-width))<=1e-7))
    throw Error('异形底面的外接尺寸与货物长宽不符。');
}

export function rotateFootprint(item:Size,turn:number):Footprint {
  if(!item.footprint||!Number.isInteger(turn)||turn<0||turn>3)throw Error('异形底面的旋转角度无效。');
  return item.footprint.map(([x,y])=>{
    switch(turn){
      case 0:return [x,y];
      case 1:return [item.width-y,x];
      case 2:return [item.length-x,item.width-y];
      default:return [y,item.length-x];
    }
  });
}

// Each group of four sends the original extrusion direction to +Z, -Z,
// +X, -X, +Y, -Y respectively. First rotate in the original XY plane.
// Reversing the second section axis where required keeps determinant +1.
// This matters for asymmetric profiles: mirrored parts are not rotations.
export function prismFrame(item:Size,turn:number):Size {
  if(!Number.isInteger(turn)||turn<0||turn>=24)throw Error('异形货物的朝向无效。');
  const u=turn%2?item.width:item.length, v=turn%2?item.length:item.width;
  if(turn<8)return {length:u,width:v,height:item.height};
  if(turn<16)return {length:item.height,width:u,height:v,axis:'x'};
  return {length:u,width:item.height,height:v,axis:'y'};
}

export function oversize(frame:Size,bin:Size){
  return [frame.length>bin.length?'长':'',frame.width>bin.width?'宽':'',frame.height>bin.height?'高':''].filter(Boolean).join('、');
}

export function orientPrism(item:Size,turn:number):Size & {turn:number;footprint:Footprint} {
  const frame=prismFrame(item,turn);
  const group=Math.floor(turn/4);
  const footprint=rotateFootprint(item,turn%4);
  if(group===1||group===3||group===4){
    const extent=frame.axis?frame.height:frame.width;
    for(const p of footprint)p[1]=extent-p[1];
  }
  return {...frame,turn,footprint};
}

export function prismVolume(s:Size):number {
  if(!s.footprint)return s.length*s.width*s.height;
  return footprintArea(s.footprint)*(s.axis==='x'?s.length:s.axis==='y'?s.width:s.height);
}

export function baseArea(p:Size):number {
  return p.footprint?footprintArea(p.footprint):p.length*p.width;
}

export function rectangle(p:Size):Footprint {
  return [[0,0],[p.length,0],[p.length,p.width],[0,p.width]];
}

export function sameBase(a:Footprint,b:Footprint):boolean {
  return a===b || (a.length===b.length&&a.every(([x,y],i)=>{
    const pt=b[i];
    return Array.isArray(pt)&&pt.length===2&&pt[0]===x&&pt[1]===y;
  }));
}

/** Intersection at the two XY positions. Mere shared edges have zero area. */
export function overlapArea(a:Placement,b:Placement):number {
  const x=b.x-a.x,y=b.y-a.y;
  const w=Math.min(a.length,x+b.length)-Math.max(0,x);
  const h=Math.min(a.width,y+b.width)-Math.max(0,y);
  if(w<=0||h<=0)return 0;
  if(!a.footprint&&!b.footprint)return w*h;
  if(!a.footprint&&w===b.length&&h===b.width)return baseArea(b);
  if(!b.footprint&&w===a.length&&h===a.width)return baseArea(a);
  if(!x&&!y&&a.footprint&&b.footprint&&sameBase(a.footprint,b.footprint))return baseArea(a);
  const p=a.footprint??rectangle(a);
  const q:Footprint=(b.footprint??rectangle(b)).map(([u,v])=>[x+u,y+v]);
  let area=0;
  for(const [outer,...holes] of polygonClipping.intersection([p],[q])){
    area+=footprintArea(outer);
    for(const hole of holes)area-=footprintArea(hole);
  }
  if(!Number.isFinite(area)||area<0)throw Error('无法核对货物底面交叠面积。');
  return area;
}

export const supported=(area:number,covered:number)=>Math.abs(area-covered)<=area*1e-11;
