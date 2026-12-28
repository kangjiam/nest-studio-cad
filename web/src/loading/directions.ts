import type {Cargo, Size} from './solver';
import {orientPrism, prismFrame} from './prism';

export type Direction = Size & {turn?:number};

function cartons(item: Cargo, bin: Size): Size[] {
  const {length: l, width: w, height: h} = item;
  const axes = [[l,w,h], [w,l,h], [l,h,w], [h,l,w], [w,h,l], [h,w,l]];
  const choices = item.rotation === 'fixed' ? 1 : item.rotation === 'upright' ? 2 : 6;
  const sizes: Size[] = [];
  for (const [length,width,height] of axes.slice(0, choices)) {
    if (length > bin.length || width > bin.width || height > bin.height) continue;
    if (!sizes.some(s => s.length === length && s.width === width && s.height === height)) {
      sizes.push({length, width, height});
    }
  }
  return sizes;
}

export function directions(item:Cargo,bin:Size):Direction[]{
  if(!item.footprint)return cartons(item,bin);
  const shapes:Direction[]=[];
  // A manual pose is a hard constraint, including when it cannot fit.
  const first=item.rotation==='manual'?item.manualTurn!:0;
  const count=item.rotation==='free'?24:item.rotation==='upright'?4:1;
  for(let turn=first;turn<first+count;turn++){
    const {length,width,height}=prismFrame(item,turn);
    if(length<=bin.length&&width<=bin.width&&height<=bin.height)
      shapes.push(orientPrism(item,turn));
  }
  // Prefer a flat contact over resting on an isolated edge. Still allow
  // profiles with no horizontal edge (e.g. rounded parts) on the floor.
  if(shapes.some(s=>s.axis))shapes.sort((a,b)=>Number(flatBase(b))-Number(flatBase(a)));
  return shapes;
}

export function flatBase(s:Size){
  return !s.axis||s.footprint!.some((p,i,ring)=>p[1]===0&&ring[(i+1)%ring.length][1]===0);
}
