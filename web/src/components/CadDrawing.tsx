import type {Point,Ring} from '../model';
import {bounds} from '../geometry/normalize';
import {unitScale,type DisplayUnit} from '../units';

// Only add centre marks to circular bores, never to arbitrary cut-outs.
export function centreMarks(holes:Ring[]) {
  let path='';
  for(const ring of holes){
    if(ring.length<8)continue;
    const [l,b,r,t]=bounds(ring),x=(l+r)/2,y=(b+t)/2,radius=(r-l+t-b)/4;
    if(!radius||ring.some(([u,v])=>Math.abs(Math.hypot(x-u,y-v)-radius)>.02*radius))continue;
    const h=1.55*radius;
    path+='M'+(x-h)+','+y+'h'+2*h+'M'+x+','+(y-h)+'v'+2*h;
  }
  return path;
}

function Dimension({span,value,transform}:{span:number;value:string;transform:string}){
  const gap=value.length*3.85+10,compact=span<gap*2+24;
  // Move the arrows outside short spans so the label remains legible.
  const arrows=compact
    ? 'M0 0l-9 -3v6Z M'+span+' 0l9 -3v6Z'
    : 'M0 0l9 -3v6Z M'+span+' 0l-9 -3v6Z';
  const line=compact?'M-14 0H'+(span+14):'M0 0H'+(span/2-gap)+'M'+(span/2+gap)+' 0H'+span;
  return <g transform={transform}>
    <g transform="translate(0 -29)">
      <path className="cad-dim-line" d={'M0 -5V24M'+span+' -5V24'+line}/>
      <path className="cad-dim-arrow" d={arrows}/>
      <text x={span/2} y={compact?-5:4.5} textAnchor="middle">{value}</text>
    </g>
  </g>;
}

function label(mm:number,displayUnit:DisplayUnit) {
  const n=mm/unitScale(displayUnit);
  return n<.005?n.toExponential(2):n.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
}

/** Parent SVG coordinates are millimetres. Convert the annotation layer
 * to CSS pixels so zooming changes the span, not arrow or type size. */
export function CadDrawing({length,width,displayUnit,unit,indicator}:{
  length?:number;width:number;displayUnit:DisplayUnit;unit:number;indicator?:Point;
}){
  const origin=indicator??(length===undefined?[0,0]:[-10,10]);
  return <g className="cad-annotations" aria-hidden="true" pointerEvents="none" transform={'scale('+unit+')'}>
    {length!==undefined&&<g className="cad-dimensions" data-unit={displayUnit}>
      <Dimension span={length/unit} value={label(length,displayUnit)} transform={'translate(0 '+(-width/unit)+')'}/>
      <Dimension span={width/unit} value={label(width,displayUnit)} transform="rotate(-90)"/>
    </g>}
    <g className="cad-axes" transform={'translate('+origin.join(' ')+')'}>
      <path d="M0 0H43" stroke="var(--axis-x)" strokeWidth="1.4"/>
      <path d="M46 0l-8 -3v6Z" fill="var(--axis-x)"/>
      <path d="M0 0V-42" stroke="var(--axis-y)" strokeWidth="1.4"/>
      <path d="M0 -44l3 8h-6Z" fill="var(--axis-y)"/>
      {!indicator&&<circle r="3" stroke="var(--cad-dimension)" fill="var(--cad-paper)"/>}
      <text x="49" y="4" fill="var(--axis-x)">X</text>
      <text x="-3" y="-46" fill="var(--axis-y)">Y</text>
    </g>
  </g>;
}
