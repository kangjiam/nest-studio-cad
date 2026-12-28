import {orientPrism} from './prism';
import {projectLoad} from './loadProjection';
import {axesText} from './orientation';
import type {Size} from './solver';

type Point=[number,number];
type Options={angle?:number; pitch?:number; dimensions?:boolean; lift?:boolean; compact?:boolean};
const coord=(n:number)=>String(+n.toFixed(3));
const xy=(p:Point)=>p.map(coord).join(',');
const line=(a:Point,b:Point)=>'M'+xy(a)+'L'+xy(b);
const colors=['#bd4039','#13734f','#135fba'];
let serial=0;

// Both the sketch shadow DOM and the project use this vector drawing.
// Its markup contains only computed numbers, fixed labels and palette colors.
// The mesh and occlusion calculations are shared with the loaded scene.
export function poseArt(original:Size,turn:number,options:Options={}):string{
  if(!original.footprint||![original.length,original.width,original.height].every(n=>Number.isFinite(n)&&n>0&&n<=100000))
    return '';
  const shape=orientPrism(original,turn);
  const {length:l,width:w,height:h}=shape;
  const {angle=32,pitch=28,dimensions=true,lift=false,compact=false}=options;
  const yaw=angle*Math.PI/180,tilt=pitch*Math.PI/180;
  const c=Math.cos(yaw),s=Math.sin(yaw),v=Math.sin(tilt),u=Math.cos(tilt);
  const span=Math.abs(c)*l+Math.abs(s)*w,rise=(Math.abs(s)*l+Math.abs(c)*w)*v+u*h;
  const k=Math.min((compact?450:425)/span,(compact?332:296)/rise);
  const cx=lift?286:300,cy=compact?209:200;
  function project(x:number,y:number,z=0):Point{
    return [cx+k*((x-l/2)*c+(y-w/2)*s),cy+k*(((x-l/2)*s-(y-w/2)*c)*v-(z-h/2)*u)];
  }
  const id='manual-pose-'+(++serial);
  const floor=[project(0,0),project(l,0),project(l,w),project(0,w)];
  const path=(pts:Point[])=>'M'+pts.map(xy).join('L')+'Z';
  const foot=project(l/2,w/2);
  const grid=['',''];
  const order=10**Math.floor(Math.log10(30/k));
  const gap=([1,2,5,10].find(n=>n*order*k>=24)??10)*order;
  const count=Math.ceil(665/(gap*k)),r=count*gap;
  for(let i=-count;i<=count;i++){
    const d=i*gap;
    grid[i%5===0?1:0]+=line(project(l/2+d,w/2-r),project(l/2+d,w/2+r))+
      line(project(l/2-r,w/2+d),project(l/2+r,w/2+d));
  }
  let faces='';
  projectLoad([{...shape,item:0,x:0,y:0,z:0}],1,yaw,tilt,project,({points,top,shade,edges})=>{
    const t=Math.round(shade*38);
    const fill=top?'#8db4e5':`rgb(${66-t},${124-t},${191-t})`;
    const outline=edges?edges.map((show,i)=>show?line(points[i],points[(i+1)%points.length]):'').join(''):path(points);
    faces+=`<path d="${path(points)}" fill="${fill}" stroke="${fill}" stroke-width=".5"/><path d="${outline}"/>`;
  });
  // Keep dimension text outside the near edges and move short labels
  // away from the arrowheads. Locations are in SVG screen coordinates.
  function dimension(a:Point,b:Point,axis:number,mm:number){
    const dx=b[0]-a[0],dy=b[1]-a[1],len=Math.hypot(dx,dy);
    if(len<1e-7)return '';
    const middle:Point=[(a[0]+b[0])/2,(a[1]+b[1])/2];
    const sign=((middle[0]-cx)*(-dy)+(middle[1]-cy)*dx)>=0?1:-1;
    const x=-dy/len*sign,y=dx/len*sign;
    const offset=(p:Point,t:number):Point=>[p[0]+x*t,p[1]+y*t];
    const a1=offset(a,21),b1=offset(b,21);
    let deg=Math.atan2(dy,dx)*180/Math.PI;
    if(deg>90)deg-=180;
    if(deg<-90)deg+=180;
    const text='XYZ'[axis]+' '+coord(mm)+' mm';
    const arrow=`<path d="M0 0 L7 -2.3 L7 2.3 Z" fill="#607fa6"/>`;
    const ends=[a1,b1].map((p,i)=>`<g transform="translate(${xy(p)}) rotate(${coord(Math.atan2(dy,dx)*180/Math.PI+i*180+(len<20?180:0))})">${arrow}</g>`).join('');
    let at=offset(middle,len>text.length*8+13?21:37);
    const callout=len<text.length*7&&axis!==2;
    if(callout){
      // Keep separate callouts even for a very tall, narrow prism.
      at=[Math.max(130,Math.min(535,span*k<140?cx+(axis===0?-66:66):at[0])),391-(axis===0?0:23)];
      deg=0;
    }
    const guide=callout?line(offset(middle,21),[at[0],at[1]-11]):'';
    const label=`<path d="${guide}" stroke="#849dbc"/><text transform="translate(${xy(at)}) rotate(${coord(deg)})" y="5" text-anchor="middle" stroke="#fff" stroke-width="6" stroke-linejoin="round" paint-order="stroke" font-size="14.5" font-weight="500" fill="#274f7f">${text}</text>`;
    return `<path fill="none" stroke="#819bbd" d="${line(a,offset(a,26))+line(b,offset(b,26))+line(a1,b1)}"/>${ends}${label}`;
  }
  const farX=c>0?0:l,farY=s>0?0:w,nearX=s>=0?l:0,nearY=c>=0?0:w;
  const dims=dimensions&&!compact?dimension(project(0,nearY),project(l,nearY),0,l)+
    dimension(project(nearX,0),project(nearX,w),1,w)+dimension(project(farX,farY),project(farX,farY,h),2,h):'';
  const compass=[[c,s*v],[s,-c*v],[0,-u]].map(([x,y],i)=>{
    const deg=Math.atan2(y,x)*180/Math.PI;
    const len=i===2?37:Math.max(21,42*Math.hypot(x,y));
    const a=deg*Math.PI/180;
    return `<g fill="${colors[i]}"><g transform="rotate(${coord(deg)})"><path stroke="${colors[i]}" stroke-width="2" d="M0 0H${coord(len)}"/><path d="M${coord(len+2)} 0l-8 -3v6Z"/></g>
      <text x="${coord((len+12)*Math.cos(a))}" y="${coord(5+(len+12)*Math.sin(a))}" font-size="14" text-anchor="middle" font-weight="600">${'XYZ'[i]}</text></g>`;
  }).join('');
  const handle=lift?`<g data-lift="" transform="translate(552 58)" style="cursor:ns-resize">
    <rect x="-23" y="-36" width="46" height="96" rx="3" fill="#fff8ec" stroke="#f2c482"/>
    <path d="M0 -26L11 -10H5V12H11L0 28L-11 12H-5V-10H-11Z" fill="#ff9a22" stroke="#bb6004"/>
    <text y="47" text-anchor="middle" font-size="14" fill="#985516">原高</text></g>`:'';
  return `<svg role="img" aria-label="手动旋转预览，${axesText(turn)}" data-turn="${turn}" data-height-scale="${k*u}" viewBox="0 0 600 420" width="100%" height="100%" style="display:block;touch-action:none;user-select:none;font-family:Segoe UI,Microsoft YaHei,sans-serif" xmlns="http://www.w3.org/2000/svg">
    <defs><radialGradient id="${id}-fade"><stop stop-color="#fff"/><stop offset=".67" stop-color="#fff" stop-opacity=".86"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
    <mask id="${id}-mask"><ellipse cx="${cx}" cy="${coord(foot[1])}" rx="305" ry="160" fill="url(#${id}-fade)"/></mask></defs>
    <g fill="none" mask="url(#${id}-mask)" stroke-width=".87"><path d="${grid[0]}" stroke="#dce7f1"/><path d="${grid[1]}" stroke="#c0d2e6"/></g>
    <path d="${path(floor)}" fill="#a1c3e2" fill-opacity=".22" stroke="#8aacca" stroke-dasharray="5 4"/>
    <g stroke="#173e70" fill="none" stroke-width="1.2" stroke-linejoin="round">${faces}</g>
    ${dims}<g transform="translate(60 351) scale(${compact?1.17:1})">${compass}<circle r="2.6" fill="#2d4661"/></g>${handle}</svg>`;
}
