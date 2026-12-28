import {useId} from 'react';
import type {Document,Result} from '../model';
import {pathData} from '../geometry/path';
import {documentPlacements} from '../geometry/placements';

export function SheetDrawing({doc,result,used,horizontal,vertical}:{
  doc:Document;result?:Result;used:number;horizontal:string;vertical:string;
}){
  const prefix=useId();
  const placements=result?.placements??documentPlacements(doc);
  const width=doc.settings.materialWidthMm;
  if(!Number.isFinite(used)||!Number.isFinite(width)||used<=0||width<=0||!placements.length)return null;
  const ids=new Map(doc.parts.map((part,i)=>[part.id,prefix+'-'+i]));
  const k=Math.min(598/used,307/width);
  const w=k*used,h=k*width,x=(680-w)/2+10,y=34;
  return <svg className="ns-sheet" role="img" aria-label="零件排布与材料尺寸"
    viewBox={'0 0 680 '+(Math.max(h,96)+49)}>
    <defs>
      {doc.parts.map(part=><path key={part.id} id={ids.get(part.id)}
        d={pathData([part.outer,...part.holes])} fillRule="evenodd" strokeWidth={Math.min(.55/k,.004*Math.min(width,used))}/>)}
    </defs>
    <g transform={'translate('+x+' '+y+')'}>
      <rect width={w} height={h} fill="#eef3fa" stroke="#376395"/>
      <g transform={'translate(0 '+h+') scale('+k+' '+(-k)+')'} fill="#477db7" stroke="#143e71">
        {placements.map((p,i)=><use key={i} href={'#'+ids.get(p.partId)}
          transform={'translate('+p.xMm+' '+p.yMm+') rotate('+p.angleDeg+')'}/>)}
      </g>
      <g fill="none" stroke="#557598" strokeWidth=".8">
        <path d={`M0 -4V-18M${w} -4V-18M0 -13H${w}M-4 0H-20M-4 ${h}H-20M-15 0V${h}`}/>
        <path d={`M-3 -10l6 -6M${w-3} -10l6 -6M-18 3l6 -6M-18 ${h+3}l6 -6`}/>
      </g>
      <g textAnchor="middle" fontSize="12" fill="#173d68">
        <text x={w/2} y="-19">{horizontal}</text>
        <text transform={'translate(-22 '+Math.max(48,h/2)+') rotate(-90)'}>{vertical}</text>
      </g>
    </g>
  </svg>;
}
