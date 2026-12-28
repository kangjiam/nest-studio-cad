import type {Size} from './solver';

export type Point3=[number,number,number];

// The solver has already oriented the section. Both the scene and the CAD
// wireframe must extrude that very same section along the placement's axis.
export function endRings(p:Size,x:number,y:number,z:number):[Point3[],Point3[]]{
  const section=p.footprint??[[0,0],[p.length,0],[p.length,p.width],[0,p.width]];
  const end=(t:number)=>section.map(([u,v]):Point3=>{
    if(p.axis==='x')return [x+t*p.length,y+u,z+v];
    if(p.axis==='y')return [x+u,y+t*p.width,z+v];
    return [x+u,y+v,z+t*p.height];
  });
  return [end(0),end(1)];
}
