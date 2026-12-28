import type {Placement} from './solver';
import {projectTurned} from './turnedProjection';

type Point=[number,number];
type Project=(x:number,y:number,z:number)=>Point;
type Side={
  index:number;a:Point;b:Point;
  left:number;right:number;depth:number;slope:number;shade:number;
};
type Node={wall:Side;before:number;after:Node[]};
export type LoadFace={
  index:number;points:Point[];top:boolean;shade:number;
  // A wall can span several height bands. Only its real edges get a stroke.
  baseEdge:boolean;capEdge:boolean;
  // Sideways loads can have clipped n-gons. Only real outline segments
  // receive a stroke. A wall slope positions CAD labels on vertical faces.
  edges?:boolean[];wallSlope?:number;
};

function footprint(p:Placement):Point[]{
  if(!p.footprint)return [[p.x,p.y],[p.x+p.length,p.y],[p.x+p.length,p.y+p.width],[p.x,p.y+p.width]];
  let signed=0;
  const ring=p.footprint.map(([x,y],i):Point=>{
    const [a,b]=p.footprint![(i+1)%p.footprint!.length];
    signed+=x*b-y*a;
    return [p.x+x,p.y+y];
  });
  return signed<0?ring.reverse():ring;
}

// All edges in a height band are disjoint in XY. Within their common
// projected horizontal interval their relative depth cannot change.
// Inserting each edge between its two active neighbours is sufficient to
// construct the full drawing order, including for interlocking concave parts.
function ordered(walls:Side[]):Node[]{
  const nodes:Node[]=[];
  let active:Node[]=[];
  for(const wall of walls){
    active=active.filter(n=>n.wall.right>wall.left+1e-8);
    let low=0,high=active.length;
    while(low<high){
      const m=(low+high)>>>1,other=active[m].wall;
      const x=(wall.left+Math.min(wall.right,other.right))/2;
      if(other.depth+(x-other.left)*other.slope < wall.depth+(x-wall.left)*wall.slope)low=m+1;
      else high=m;
    }
    const node:Node={wall,before:0,after:[]};
    if(low){active[low-1].after.push(node);node.before++;}
    if(low<active.length){node.after.push(active[low]);active[low].before++;}
    active.splice(low,0,node);nodes.push(node);
  }
  // A zero-indegree node may already have left the sweep when the next
  // disconnected part starts. Keeping these roots also preserves hit order.
  const queue=nodes.filter(n=>!n.before);
  for(let i=0;i<queue.length;i++){
    for(const next of queue[i].after)if(--next.before===0)queue.push(next);
  }
  return queue;
}

// Shared between the interactive canvas and the vector drawings used by
// printing and CAD. Split at top elevations, draw the walls back to front
// then cap each finished prism. A bounding box is not an occlusion surface.
export function projectLoad(boxes:Placement[],step:number,yaw:number,pitch:number,
  project:Project,paint:(face:LoadFace)=>void){
  if(boxes.some((p,i)=>i<step&&p.axis))return projectTurned(boxes,step,yaw,pitch,project,paint);
  const c=Math.cos(yaw),s=Math.sin(yaw),caps=new Map<number,number[]>();
  const rings:Point[][]=[],walls:Side[]=[];
  for(let index=0;index<Math.min(step,boxes.length);index++){
    const p=boxes[index],ring=footprint(p),top=p.z+p.height;
    rings.push(ring);
    if(!caps.has(top))caps.set(top,[]);
    caps.get(top)!.push(index);
    if(Math.cos(pitch)<1e-7)continue;
    for(let i=0;i<ring.length;i++){
      const a=ring[i],b=ring[(i+1)%ring.length],dx=b[0]-a[0],dy=b[1]-a[1];
      const span=dx*c+dy*s;
      if(span<=1e-8)continue;
      const left=a[0]*c+a[1]*s;
      walls.push({index,a,b,left,right:left+span,depth:a[0]*s-a[1]*c,
        slope:(dx*s-dy*c)/span,shade:Math.abs(dy)/Math.hypot(dx,dy)});
    }
  }
  walls.sort((a,b)=>a.left-b.left);
  let bottom=0;
  for(const z of [...caps.keys()].sort((a,b)=>a-b)){
    const strip=walls.filter(({index})=>{
      const p=boxes[index];
      return p.z<z&&p.z+p.height>=z;
    });
    for(const {wall} of ordered(strip)){
      const {index,a,b,shade}=wall,p=boxes[index],lo=Math.max(bottom,p.z);
      paint({index,top:false,shade,baseEdge:lo===p.z,capEdge:z===p.z+p.height,
        points:[project(...a,lo),project(...b,lo),project(...b,z),project(...a,z)]});
    }
    if(Math.sin(pitch)>1e-7)for(const index of caps.get(z)!){
      paint({index,top:true,shade:0,baseEdge:true,capEdge:true,
        points:rings[index].map(p=>project(...p,z))});
    }
    bottom=z;
  }
}
