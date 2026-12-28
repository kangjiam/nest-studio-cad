import {footprintArea,rectangle,type Footprint} from './prism';
import type {Placement,Size} from './solver';

export type Cell={x:number;y:number;z:number;length:number;width:number;height:number};
const span={x:'length',y:'width',z:'height'} as const;
type Direction=keyof typeof span;
const axes:Direction[]=['z','x','y'];
const volume=(r:Cell)=>r.length*r.width*r.height;

// Split only the intersecting core at each step. Opposite strips from
// different axes must not overlap, even if two occupied envelopes overlap.
function subtract(free:Cell,box:Placement,result:Cell[]){
  if(free.x>=box.x+box.length||free.x+free.length<=box.x||
    free.y>=box.y+box.width||free.y+free.width<=box.y||
    free.z>=box.z+box.height||free.z+free.height<=box.z){
    result.push(free);
    return;
  }
  const core={...free};
  for(const a of axes){
    const dim=span[a],end=core[a]+core[dim],lo=box[a],hi=box[a]+box[dim];
    if(core[a]<lo){
      result.push({...core,[dim]:lo-core[a]});
      core[a]=lo;
      core[dim]=end-lo;
    }
    if(hi<end){
      result.push({...core,[a]:hi,[dim]:end-hi});
      core[dim]=hi-core[a];
    }
  }
}

function join(cells:Cell[]){
  for(let pass=0;pass<3;pass++){
    const size=cells.length;
    for(const axis of axes){
      const dim=span[axis],[b,c]=axes.filter(a=>a!==axis);
      cells.sort((p,q)=>p[b]-q[b]||p[c]-q[c]||p[span[b]]-q[span[b]]||p[span[c]]-q[span[c]]||p[axis]-q[axis]);
      const next:Cell[]=[];
      for(const cell of cells){
        const prev=next[next.length-1];
        if(prev&&prev[axis]+prev[dim]===cell[axis]&&prev[b]===cell[b]&&prev[c]===cell[c]&&
          prev[span[b]]===cell[span[b]]&&prev[span[c]]===cell[span[c]])prev[dim]+=cell[dim];
        else next.push(cell);
      }
      cells=next;
    }
    if(cells.length===size)break;
  }
  return cells;
}

// Use bounding rectangles only for the volume highlights. The total and
// the height sections below retain every concavity of the original prism.
export function vacantCells(bin:Size,boxes:Placement[]){
  let cells:Cell[]=[{x:0,y:0,z:0,length:bin.length,width:bin.width,height:bin.height}];
  for(const [i,p] of boxes.entries()){
    const next:Cell[]=[];
    for(const free of cells)subtract(free,p,next);
    cells=i%40===39?join(next):next;
  }
  return join(cells).sort((p,q)=>volume(q)-volume(p)||p.z-q.z||p.y-q.y||p.x-q.x);
}

// At a horizontal edge choose the section immediately above the plane.
// A tipped non-convex prism can yield several disconnected intervals.
export function sectionRings(p:Placement,z:number):Footprint[]{
  const h=z-p.z;
  if(h<0||h>=p.height)return [];
  if(!p.axis||!p.footprint)return [(p.footprint??rectangle(p)).map(([x,y])=>[x+p.x,y+p.y])];
  const cuts:number[]=[],rings:Footprint[]=[];
  for(const [i,pt] of p.footprint.entries()){
    const other=p.footprint[(i+1)%p.footprint.length];
    const [a,b]=pt[1]<other[1]?[pt,other]:[other,pt];
    if(a[1]<=h&&h<b[1])cuts.push(a[0]+(b[0]-a[0])*(h-a[1])/(b[1]-a[1]));
  }
  cuts.sort((a,b)=>a-b);
  for(let i=1;i<cuts.length;i+=2){
    const start=cuts[i-1],end=cuts[i];
    if(start>=end)continue;
    const x=p.x+(p.axis==='y'?start:0),y=p.y+(p.axis==='x'?start:0);
    const right=p.x+(p.axis==='y'?end:p.length),back=p.y+(p.axis==='x'?end:p.width);
    rings.push([[x,y],[right,y],[right,back],[x,back]]);
  }
  return rings;
}
export function sectionAt(bin:Size,boxes:Placement[],z:number){
  const pieces=boxes.flatMap(p=>sectionRings(p,z).map(ring=>({item:p.item,ring})));
  const total=bin.length*bin.width;
  const free=Math.max(0,total-pieces.reduce((n,p)=>n+footprintArea(p.ring),0));
  return {pieces,total,free};
}
