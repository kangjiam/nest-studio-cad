import type {Document,Placement,Result} from '../model';
import type {Camera} from '../geometry/gestures';
import {documentPlacements} from '../geometry/placements';

type Extents=[number,number,number,number];

/** World bounds in millimetres, including rotation and every demanded copy. */
export function cadExtents(doc:Document,placements:Placement[]=documentPlacements(doc)):Extents|undefined {
  const parts=new Map(doc.parts.map(p=>[p.id,p.outer]));
  let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
  for(const p of placements){
    const angle=p.angleDeg*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle);
    for(const [x,y] of parts.get(p.partId)??[]){
      const u=p.xMm+x*c-y*s,v=p.yMm+x*s+y*c;
      x0=Math.min(x0,u);x1=Math.max(x1,u);y0=Math.min(y0,v);y1=Math.max(y1,v);
    }
  }
  return x1>x0&&y1>y0?[x0,y0,x1,y1]:undefined;
}

/** A draft's rightmost edge plus the requested margin is a preview only.
 * It grants no validation status and never changes the editable positions. */
export function cadSheetLength(doc:Document,result?:Pick<Result,'usedLengthMm'>,bounds?:Extents):number|undefined {
  if(result)return result.usedLengthMm;
  const box=bounds??cadExtents(doc);
  const {materialWidthMm:width,clearanceMm:gap}=doc.settings;
  if(!box||box[0]<-1e-6||box[1]<-1e-6||box[3]>width+1e-6||!(width>0&&gap>=0&&gap<width))return;
  return box[2]+gap;
}

/** Reserve screen space for dimension leaders without shrinking very long strips. */
export function cadFit(size:{width:number;height:number},box?:Extents):Camera {
  const [x0,y0,x1,y1]=box??[0,0,180,120];
  const {width,height}=size;
  const span=(n:number)=>Math.max(n*.6,n-Math.min(135,Math.max(98,n*.12)));
  const unit=Math.max((x1-x0)/span(width),(y1-y0)/span(height));
  const w=width*unit,h=height*unit;
  return {x:(x0+x1-w)/2-6*unit,y:(-y0-y1-h)/2-6*unit,w,h};
}
