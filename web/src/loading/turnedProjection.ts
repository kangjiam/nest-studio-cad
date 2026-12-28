import type {Placement} from './solver';
import type {LoadFace} from './loadProjection';
import {endRings,type Point3} from './prismMesh';

type Face={
  index:number;normal:Point3;offset:number;points:Point3[];
  // If cut, record which edges actually belong to the cargo.
  edges?:boolean[];
};
type Node={normal:Point3;faces:Face[];back?:Node;front?:Node};
const cache=new WeakMap<Placement[],Node>();
const dot=(a:Point3,b:Point3)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const epsilon=1e-7;

function mesh(p:Placement,index:number,faces:Face[]){
  const [a,b]=endRings(p,p.x,p.y,p.z);
  // U,V are the two local coordinates in the section, W is the extrusion.
  const w=p.axis==='x'?0:p.axis==='y'?1:2,u=w===0?1:0,v=w===2?1:2;
  function face(points:Point3[],normal:Point3){
    faces.push({index,normal,offset:dot(points[0],normal),points});
  }
  const axis:Point3=[0,0,0];
  axis[w]=1;
  face(b,axis);
  face(a,[-axis[0],-axis[1],-axis[2]]);
  // Both section windings occur after rotation. Compute outward normals
  // in section coordinates to handle the XZ plane's reversed handedness.
  let area=0;
  for(let i=1;i<a.length-1;i++){
    area+=(a[i][u]-a[0][u])*(a[i+1][v]-a[0][v])-(a[i][v]-a[0][v])*(a[i+1][u]-a[0][u]);
  }
  let convex=true;
  for(let i=0;i<a.length;i++){
    const j=(i+1)%a.length,du=a[j][u]-a[i][u],dv=a[j][v]-a[i][v];
    const length=Math.hypot(du,dv);
    if(!length)continue;
    const k=Math.sign(area)/length,normal:Point3=[0,0,0];
    normal[u]=dv*k;normal[v]=-du*k;
    const next=a[(j+1)%a.length];
    if((next[u]-a[j][u])*normal[u]+(next[v]-a[j][v])*normal[v]>epsilon)convex=false;
    face([a[i],a[j],b[j],b[i]],normal);
  }
  return convex;
}

function side(face:Face,plane:Face){
  let mask=0;
  for(const point of face.points){
    const d=dot(point,plane.normal)-plane.offset;
    if(d>epsilon)mask|=1;
    if(d< -epsilon)mask|=2;
    if(mask===3)break;
  }
  return mask;
}

// Prefer balanced partitions that separate entire pieces without cuts.
function splitter(faces:Face[]){
  let best=faces[0],score=Infinity;
  const count=Math.min(9,faces.length);
  for(let i=0;i<count;i++){
    const plane=faces[Math.floor((i+.5)*faces.length/count)];
    let front=0,back=0,cuts=0;
    for(const f of faces){
      const mask=side(f,plane);
      if(mask===1)front++;
      if(mask===2)back++;
      if(mask===3)cuts++;
    }
    const cost=8*cuts+Math.max(front,back);
    if(cost<score){best=plane;score=cost;}
  }
  return best;
}

function clip(face:Face,plane:Face,sign:number):Face{
  const points:Point3[]=[],edges:boolean[]=[];
  for(let i=0;i<face.points.length;i++){
    const a=face.points[i],b=face.points[(i+1)%face.points.length];
    const da=sign*(dot(a,plane.normal)-plane.offset),db=sign*(dot(b,plane.normal)-plane.offset);
    const real=face.edges?.[i]??true;
    if(da>=-epsilon){
      points.push(a);
      edges.push(real&&(da>epsilon||db>=-epsilon));
    }
    if((da>epsilon&&db< -epsilon)||(da< -epsilon&&db>epsilon)){
      const t=da/(da-db);
      points.push([a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1]),a[2]+t*(b[2]-a[2])]);
      edges.push(real&&db>0);
    }
  }
  return {...face,points,edges};
}

// With several extrusion directions there is no common set of horizontal
// bands. A BSP splits crossing faces once, so concavities may occlude other
// cargo on either side, in every view. Only traversal changes on orbit.
function partition(faces:Face[]):Node{
  const plane=splitter(faces),back:Face[]=[],front:Face[]=[],same:Face[]=[];
  for(const face of faces){
    switch(side(face,plane)){
      case 0:same.push(face);break;
      case 1:front.push(face);break;
      case 2:back.push(face);break;
      case 3:front.push(clip(face,plane,1));back.push(clip(face,plane,-1));break;
    }
  }
  return {normal:plane.normal,faces:same,back:back.length?partition(back):undefined,front:front.length?partition(front):undefined};
}

// First split whole placements along clear coordinate planes. This keeps
// unrelated profiles from cutting each other into tiny rendering primitives.
function build(boxes:Placement[],indices:number[]):Node{
  const axes=['x','y','z'] as const,sizes=['length','width','height'] as const;
  let cut=0,axis=-1,best=indices.length;
  if(indices.length>1)for(let k=0;k<3;k++){
    const start=axes[k],length=sizes[k];
    indices.sort((i,j)=>boxes[i][start]-boxes[j][start]);
    let end=-Infinity;
    for(let i=0;i<indices.length;i++){
      const b=boxes[indices[i]],cost=Math.abs(indices.length-2*i);
      if(b[start]>=end&&cost<best){cut=i;axis=k;best=cost;}
      end=Math.max(end,b[start]+b[length]);
    }
    if(best<=1)break;
  }
  if(axis>=0){
    const normal:Point3=[0,0,0],start=axes[axis];
    normal[axis]=1;
    indices.sort((i,j)=>boxes[i][start]-boxes[j][start]);
    return {normal,faces:[],back:build(boxes,indices.slice(0,cut)),front:build(boxes,indices.slice(cut))};
  }
  const faces:Face[]=[];
  for(const i of indices){
    // On a single convex piece all front-facing polygons are disjoint.
    if(mesh(boxes[i],i,faces)&&indices.length===1)return {normal:faces[0].normal,faces};
  }
  return partition(faces);
}

export function projectTurned(boxes:Placement[],step:number,yaw:number,pitch:number,
  project:(x:number,y:number,z:number)=>[number,number],paint:(face:LoadFace)=>void){
  let root=cache.get(boxes);
  if(!root){
    root=build(boxes,boxes.map((_,i)=>i));
    cache.set(boxes,root);
  }
  // The CAD orbit shortens the vertical basis, changing the effective ray.
  const o=project(0,0,0),x=project(1,0,0),y=project(0,1,0),z=project(0,0,1);
  const vertical=Math.abs(z[1]-o[1])/Math.hypot(x[0]-o[0],y[0]-o[0]);
  const eye:Point3=[Math.sin(yaw)*vertical,-Math.cos(yaw)*vertical,Math.sin(pitch)];
  function visit(node:Node|undefined){
    if(!node)return;
    const forward=dot(eye,node.normal)>0;
    visit(forward?node.back:node.front);
    for(const {index,normal,points,edges} of node.faces){
      if(index>=step||dot(eye,normal)<epsilon)continue;
      const tangent=project(-normal[1],normal[0],0);
      const wallSlope=Math.abs(normal[2])<epsilon?(tangent[1]-o[1])/(tangent[0]-o[0]):Infinity;
      paint({index,top:normal[2]>1-epsilon,shade:Math.abs(normal[0]),baseEdge:true,capEdge:true,
        points:points.map(p=>project(...p)),edges,wallSlope});
    }
    visit(forward?node.front:node.back);
  }
  visit(root);
}
