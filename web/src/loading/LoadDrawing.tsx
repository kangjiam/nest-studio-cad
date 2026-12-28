import {cadOrbit,depthOrder,tint,cargoColor} from './render';
import type {Placement,Size} from './solver';
import {projectLoad} from './loadProjection';
import type {ReactNode} from 'react';

// Vector projection of the complete bin, independent of playback and selection.
// The CAD home view looks at the low X, high Y and high Z faces.
export function LoadDrawing({bin,boxes}:{bin:Size;boxes:Placement[]}){
  const c=Math.cos(cadOrbit.yaw),s=Math.sin(cadOrbit.yaw);
  const pitch=.36,vertical=Math.cos(pitch),v=Math.sin(pitch);
  const width=-bin.length*c-bin.width*s;
  const height=(-bin.length*s-bin.width*c)*v+bin.height*vertical;
  const pad=Math.max(width,height)*.022;
  function corners(b:Size,x=0,y=0,z=0){
    return Array.from({length:8},(_,i)=>{
      const a=x+(i&1?b.length:0),d=y+(i&2?b.width:0),h=z+(i&4?b.height:0);
      return (width+a*c+d*s)+','+(((a-bin.length)*s-d*c)*v+(bin.height-h)*vertical);
    });
  }
  const frame=corners(bin);
  const line=(points:string[],...indices:number[])=>indices.map(i=>points[i]).join(' ');
  const mixed=boxes.some(b=>b.footprint);
  const drawing:ReactNode[]=[];
  if(mixed){
    projectLoad(boxes,boxes.length,cadOrbit.yaw,pitch,
      (x,y,z)=>[width+x*c+y*s,((x-bin.length)*s-y*c)*v+(bin.height-z)*vertical],
      ({index,points,shade,top,baseEdge,capEdge,edges})=>{
        const base=cargoColor(boxes[index].item),fill=tint(base,top?.48:.16-shade*.24);
        const stroke=tint(base,-.48),p=points.map(pt=>pt.join(','));
        if(edges){
          drawing.push(<g key={drawing.length} stroke={stroke}>
            <polygon points={p.join(' ')} stroke="none" fill={fill}/>
            {edges.map((visible,i)=>visible&&<polyline key={i} points={line(p,i,(i+1)%p.length)}/>)}
          </g>);
        }else if(top||baseEdge&&capEdge){
          drawing.push(<polygon key={drawing.length} points={p.join(' ')} stroke={stroke} fill={fill}/>);
        }else{
          drawing.push(<g key={drawing.length} stroke={stroke}>
            <polygon points={p.join(' ')} stroke={fill} fill={fill}/>
            <polyline points={line(p,0,3)}/><polyline points={line(p,1,2)}/>
            {baseEdge&&<polyline points={line(p,0,1)}/>}
            {capEdge&&<polyline points={line(p,2,3)}/>}
          </g>);
        }
      });
  }
  return <svg className="ns-load-drawing" role="img" aria-label="整箱装载示意图"
    viewBox={[-pad,-pad,width+2*pad,height+2*pad].join(' ')} stroke="#547294" strokeLinejoin="round" fill="none">
    <polygon points={line(frame,0,1,3,2)} fill="#e8eff7"/>
    <polyline points={line(frame,3,7,5,1,0,4,5)} strokeDasharray="3 2"/>
    {mixed?drawing:depthOrder(boxes,6).map(i=>{
      const b=boxes[i],p=corners(b,b.x,b.y,b.z),base=cargoColor(b.item);
      return <g key={i} stroke={tint(base,-.48)}>
        <polygon points={line(p,0,2,6,4)} fill={tint(base,-.08)}/>
        <polygon points={line(p,2,3,7,6)} fill={tint(base,.16)}/>
        <polygon points={line(p,4,5,7,6)} fill={tint(base,.48)}/>
      </g>;
    })}
    <polyline points={line(frame,0,4,6,7,3,2,0)}/>
    <polyline points={line(frame,2,6)}/>
  </svg>;
}
