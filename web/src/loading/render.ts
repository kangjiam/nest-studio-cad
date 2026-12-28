import type {Cell} from './space';
import type {Placement,Size} from './solver';
import {color} from '../linear/Icon';
import {projectLoad} from './loadProjection';

export type Camera={yaw:number;pitch:number;zoom:number;dx:number;dy:number};
export const orbit:Camera={yaw:.55,pitch:.43,zoom:1,dx:0,dy:0};
export const cadOrbit:Camera={...orbit,yaw:Math.PI+Math.atan2(182,355),pitch:.22};
export type CadOptions={axes:boolean;grid:boolean;markers:boolean;upright:boolean[];vacancy?:{cells:Cell[];chosen:number}};
const cargoColors=['#21569f','#3584cf','#e0a13f','#399381','#279fb8','#9b69be','#bf6d52','#4a95ad','#d38265','#8b9951'];
export const cargoColor=(i:number)=>cargoColors[i%cargoColors.length];
type Point=[number,number];
type Hit={index:number;path:Path2D};
const cache=new WeakMap<Placement[],Map<number,number[]>>();
const end=[1,2,4];
const faces=[[0,2,6,4],[0,1,5,4],[0,1,3,2]];

// A non-overlapping pair can occlude only along axes on which the ranges
// separate in the same direction. Their order is constant per view octant.
export function depthOrder(boxes:Placement[],near:number){
  if(!cache.has(boxes))cache.set(boxes,new Map());
  const orders=cache.get(boxes)!;
  if(orders.has(near))return orders.get(near)!;
  const extents=boxes.map(p=>{
    const x=near&1?p.x:-p.x-p.length,y=near&2?p.y:-p.y-p.width;
    return {x,y,z:p.z,X:x+p.length,Y:y+p.width,Z:p.z+p.height};
  });
  const visited=new Set<number>(),order:number[]=[];
  function draw(i:number){
    if(visited.has(i))return;
    visited.add(i);
    const a=extents[i];
    for(let j=0;j<boxes.length;j++){
      const b=extents[j];
      if(b.x<a.X&&b.y<a.Y&&b.z<a.Z&&(b.X<=a.x||b.Y<=a.y||b.Z<=a.z))draw(j);
    }
    order.push(i);
  }
  for(let i=0;i<boxes.length;i++)draw(i);
  orders.set(near,order);
  return order;
}

function polygon(points:Point[]){
  const path=new Path2D();
  path.moveTo(...points[0]);
  for(let i=1;i<points.length;i++)path.lineTo(...points[i]);
  path.closePath();return path;
}
export function tint(base:string,amount:number){
  if(base.startsWith('#')){
    const values=[1,3,5].map(i=>parseInt(base.slice(i,i+2),16));
    const target=amount>0?255:12;
    return 'rgb('+values.map(v=>Math.round(v+(target-v)*Math.abs(amount))).join(',')+')';
  }
  return base.replace('73%',Math.floor(69+amount*48)+'%');
}

// Pointer editing and drawing must use one projection, including the
// shortened vertical CAD axis and the user's zoom and pan.
export function projection(bin:Size,camera:Camera,w:number,h:number,cad=true,labels=true){
  const {yaw,pitch,zoom,dx,dy}=camera;
  const c=Math.cos(yaw),s=Math.sin(yaw),u=Math.cos(pitch),v=Math.sin(pitch);
  // In the desktop axonometric view shorten the vertical axis a little, while
  // all principal orthographic views remain at true scale.
  const vertical=cad?u*(1-.24*u*Math.min(1,v/.2)):u;
  const basis:Point[]=[[c,s*v],[s,-c*v],[0,-vertical]];
  const dims=[bin.length,bin.width,bin.height];
  const extent=(axis:number)=>basis.reduce((sum,p,i)=>sum+Math.abs(p[axis])*dims[i],0);
  const pad=w<480?33:48;
  const scale=Math.max(.0001,Math.min((w-(cad?Math.max(86,w*.13):pad*2))/extent(0),
    (h-(cad?Math.min(83,Math.max(59,h*.10)):pad*1.65))/extent(1)))*zoom;
  const cx=w/2+dx,cy=h/2+dy-(cad?8:labels?4:0);
  const project=(x:number,y:number,z:number):Point=>{
    x-=bin.length/2;y-=bin.width/2;z-=bin.height/2;
    return [cx+(x*c+y*s)*scale,cy+((x*s-y*c)*v-z*vertical)*scale];
  };
  const axes= v>.12 ? ['x','y'] as const : Math.abs(c)>=Math.abs(s)?['x','z'] as const:['y','z'] as const;
  function translate(sx:number,sy:number){
    const a=sx/scale,b=sy/scale;
    if(axes[1]==='y')return {x:c*a+s*b/v,y:s*a-c*b/v,z:0};
    const x=axes[0]==='x'?a/c:0,y=axes[0]==='y'?a/s:0;
    return {x,y,z:((x*s-y*c)*v-b)/vertical};
  }
  return {project,translate,axes,scale,basis,dims,c,s,u,v};
}

export function paint(canvas:HTMLCanvasElement,bin:Size,boxes:Placement[],step:number,
  camera:Camera,selected:number,dark:boolean,labels:boolean,cad?:CadOptions):Hit[]{
  const ctx=canvas.getContext('2d')!;
  const w=canvas.clientWidth,h=canvas.clientHeight,dpr=Math.min(2,window.devicePixelRatio||1);
  if(!w||!h)return [];
  if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){
    canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);
  }
  ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);ctx.lineJoin='round';
  const {yaw,pitch}=camera;
  const {project,c,s,u,v,basis,dims,scale}=projection(bin,camera,w,h,!!cad,labels);
  function corners(x:number,y:number,z:number,p:Size){
    return Array.from({length:8},(_,i)=>project(x+(i&1?p.length:0),y+(i&2?p.width:0),z+(i&4?p.height:0)));
  }
  const bounds=corners(0,0,0,bin);
  const near=(s>=0?1:0)|(c<=0?2:0)|4;
  const far=near^7;
  function line(a:Point,b:Point,stroke:string,width=1){
    ctx.beginPath();ctx.moveTo(...a);ctx.lineTo(...b);
    ctx.lineWidth=width;ctx.strokeStyle=stroke;ctx.stroke();
  }
  const floor=polygon(faces[2].map(i=>bounds[i]));
  ctx.save();ctx.shadowColor=dark?'#0008':'#233a521e';ctx.shadowBlur=cad?0:20;ctx.shadowOffsetY=cad?5:10;
  ctx.fillStyle=dark?'#23353f':cad?'#dce6f0':'#e6edf0';ctx.fill(floor);ctx.restore();
  const grid=dark?'#435662':'#c8d4db';
  if(!cad||cad.grid)for(let i=1;i<12;i++){
    const x=i*bin.length/12,y=i*bin.width/12;
    line(project(x,0,0),project(x,bin.width,0),grid,.65);
    line(project(0,y,0),project(bin.length,y,0),grid,.65);
  }
  function frame(front:boolean){
    for(const bit of end){
      for(let i=0;i<8;i++)if(!(i&bit)){
        const onFront=(i|bit)===(near|bit);
        if(front!==onFront)continue;
        const hidden=(i|bit)===(far|bit);
        ctx.setLineDash(hidden?[4,5]:front&&(!cad||bit===4)?[6,4]:[]);
        line(bounds[i],bounds[i|bit],hidden&&!cad?grid:dark?'#99afbc':cad?'#486888':'#8295a5',hidden?1:1.25);
      }
    }
    ctx.setLineDash([]);
    if(cad&&front)bounds.forEach(([x,y],i)=>{
      if(i===far)return;
      ctx.strokeStyle=dark?'#a8c7e7':'#486888';ctx.fillStyle=dark?'#23384a':'#fff';
      ctx.fillRect(x-2,y-2,4,4);ctx.strokeRect(x-2,y-2,4,4);
    });
  }
  frame(false);
  const hits:Hit[]=[];
  const marks:{at:number;a:Point;aw:number;ah:number;slope:number;item:number}[]=[];
  const rects:{left:number;top:number;right:number;bottom:number}[]=[];
  const light=[-.19,-.035,.22];
  if(boxes.some(b=>b.footprint)){
    const candidates=new Map<number,(typeof marks)[number]>();
    projectLoad(boxes,step,yaw,pitch,project,({index,points,top,shade,baseEdge,capEdge,edges,wallSlope})=>{
      const b=boxes[index],base=cad?cargoColor(b.item):color(b.item),shape=polygon(points);
      const active=index===selected;
      const fill=tint(base,top?(cad?.36:.22):.04-.31*shade);
      ctx.fillStyle=fill;ctx.fill(shape);
      const edge=active?(dark?'#fff':'#003f33'):tint(base,-.55);
      const lineWidth=active?2.4:cad?1.25:.9;
      if(active){ctx.fillStyle='rgba(255,255,255,.18)';ctx.fill(shape);}
      if(edges){
        edges.forEach((real,i)=>{if(real)line(points[i],points[(i+1)%points.length],edge,lineWidth);});
      }else if(top||baseEdge&&capEdge){
        ctx.strokeStyle=edge;ctx.lineWidth=lineWidth;ctx.stroke(shape);
      }else{
        // Seal the fill at internal cuts without drawing a false carton seam.
        line(points[0],points[1],baseEdge?edge:fill,baseEdge?lineWidth:1);
        line(points[2],points[3],capEdge?edge:fill,capEdge?lineWidth:1);
        line(points[0],points[3],edge,lineWidth);line(points[1],points[2],edge,lineWidth);
      }
      if(cad?.markers){
        const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
        const rect={left:Math.min(...xs),right:Math.max(...xs),top:Math.min(...ys),bottom:Math.max(...ys)};
        rects.push(rect);
        if(wallSlope!==undefined){
          // In the wall's own skewed frame, look for a label corner that
          // really lies on the face (the projected cutout may be empty).
          const aw=rect.right-rect.left;
          if(aw>44&&aw>(candidates.get(index)?.aw??0)&&Math.abs(wallSlope)<.72){
            const ys=points.map(([x,y])=>y-(x-rect.left)*wallSlope);
            const top=Math.min(...ys),ah=Math.max(...ys)-top;
            if(ah>28){
              const fs=Math.min(14,aw/5,ah/3);
              for(const [dx,dy] of [[0,0],[aw-2.4*fs,0],[0,ah-2*fs],[aw-2.4*fs,ah-2*fs]]){
                const a:Point=[rect.left+dx,top+dx*wallSlope+dy];
                const fits=[.7,1.5,2.2].every(x=>[.5,1.6].every(y=>
                  ctx.isPointInPath(shape,(a[0]+x*fs)*dpr,(a[1]+(x*wallSlope+y)*fs)*dpr)));
                if(fits){candidates.set(index,{at:hits.length,a,aw,ah,slope:wallSlope,item:b.item});break;}
              }
            }
          }
        }else if(!top){
          const a=points[3],d=points[2],aw=d[0]-a[0],ah=points[0][1]-a[1],slope=(d[1]-a[1])/aw;
          if(aw>44&&ah>28&&Math.abs(slope)<.72&&aw>(candidates.get(index)?.aw??0))
            candidates.set(index,{at:hits.length,a,aw,ah,slope,item:b.item});
        }
      }
      // Hit testing uses the same back-to-front order as the visible faces.
      hits.push({index,path:shape});
    });
    marks.push(...candidates.values());
  }else for(const index of depthOrder(boxes,near)){
    if(index>=step)continue;
    const b=boxes[index],p=corners(b.x,b.y,b.z,b);
    const base=cad?cargoColor(b.item):color(b.item),silhouette=new Path2D();
    for(let axis=0;axis<3;axis++){
      if(Math.abs([s*u,c*u,v][axis])<1e-7)continue;
      const points=faces[axis].map(i=>p[i|(near&end[axis])]);
      const shape=polygon(points);
      silhouette.addPath(shape);
      if(cad){
        const x=points[0][0],y=points[0][1];
        const g=ctx.createLinearGradient(x,y,points[2][0],points[2][1]);
        g.addColorStop(0,tint(base,[-.37,-.06,.45][axis]));
        g.addColorStop(1,tint(base,[-.18,.10,.24][axis]));
        ctx.fillStyle=g;ctx.fill(shape);
        ctx.strokeStyle=tint(base,-.55);ctx.lineWidth=1.3;ctx.stroke(shape);
        // A shallow bevel keeps adjacent cartons legible even in dense layers.
        if(axis!==2){
          const [a,d]=points[2][0]>points[3][0]?[points[3],points[2]]:[points[2],points[3]];
          const aw=d[0]-a[0],ah=points[0][1]-points[3][1];
          line([a[0],a[1]+.9],[d[0],d[1]+.9],'#ffffffa6',.95);
          line([a[0]+.7,a[1]+1],[a[0]+.7,a[1]+ah-.5],'#ffffff63',.75);
          if(cad.markers&&axis===(Math.abs(c)>=Math.abs(s)?1:0)&&aw>44&&ah>28&&Math.abs(d[1]-a[1])<aw*.72){
            marks.push({at:hits.length,a,aw,ah,slope:(d[1]-a[1])/aw,item:b.item});
          }
        }
      }else{
        ctx.fillStyle=tint(base,light[axis]);ctx.fill(shape);
        ctx.strokeStyle=dark?'rgba(15,30,41,.70)':'rgba(25,54,73,.57)';
        ctx.lineWidth=.9;ctx.stroke(shape);
      }
      if(index===selected){
        ctx.fillStyle='rgba(255,255,255,.18)';ctx.fill(shape);
        ctx.strokeStyle=dark?'#ffffff':'#003f33';ctx.lineWidth=2.4;ctx.stroke(shape);
      }
    }
    hits.push({index,path:silhouette});
    if(cad?.markers){
      const px=p.map(v=>v[0]),py=p.map(v=>v[1]);
      rects.push({left:Math.min(...px),right:Math.max(...px),top:Math.min(...py),bottom:Math.max(...py)});
    }
  }
  // Only annotate faces with unobstructed label space. Test the hit paths in
  // painter order and reject hidden labels without reading back canvas pixels.
  const stackedSections=boxes.some((p,i)=>i<step&&p.axis);
  if(cad?.markers)for(const {at,a,aw,ah,slope,item} of marks){
    const covered=(x:number,y:number)=>{
      const xx=a[0]+x,yy=a[1]+slope*x+y;
      if(stackedSections&&!ctx.isPointInPath(hits[at].path,xx*dpr,yy*dpr))return true;
      for(let i=hits.length-1;i>at;i--){
        const r=rects[i];
        if(xx>=r.left&&xx<=r.right&&yy>=r.top&&yy<=r.bottom&&ctx.isPointInPath(hits[i].path,xx*dpr,yy*dpr))return true;
      }
      return false;
    };
    const fs=Math.min(14,aw/5,ah/3);
    if(covered(fs*.7,fs*.5)||covered(fs*2.2,fs*1.6)||covered(fs*.7,fs*1.6)||covered(fs*2.2,fs*.5))continue;
    const x=aw*.73,y=ah-16,show=aw>77&&ah>52&&cad.upright[item]&&
      !covered(x-9,y+8)&&!covered(x+9,y+8)&&!covered(x-9,y-8)&&!covered(x+9,y-8);
    ctx.save();ctx.transform(1,slope,0,1,a[0],a[1]);
    const ink=item%cargoColors.length===2?'#593e14':'#f8fcff';
    ctx.font='500 '+fs+'px "Segoe UI",sans-serif';ctx.fillStyle=ink;
    ctx.textBaseline='alphabetic';ctx.textAlign='left';
    ctx.fillText(String(item+1).padStart(2,'0'),fs*.7,fs*1.5);
    if(show){
      ctx.translate(x,y);ctx.globalAlpha=.7;
      line([-8,7],[8,7],ink,1.3);
      for(const dx of [-4,4]){
        line([dx,-6],[dx,4],ink,1.3);
        line([dx,-7],[dx-3,-3],ink,1.3);
        line([dx,-7],[dx+3,-3],ink,1.3);
      }
    }
    ctx.restore();
  }
  if(!cad?.vacancy){
    // The visible path, not just the projected centre of the envelope,
    // determines whether a lock marker belongs on this side of the load.
    const shown=new Set<number>();
    for(let i=hits.length-1;i>=0;i--){
      const index=hits[i].index,p=boxes[index];
      if(!p?.locked||shown.has(index))continue;
      const centres=[[.5,.5,.5],[.5,.5,1],[.5,c<=0?1:0,.5],[s>=0?1:0,.5,.5]];
      for(const [a,b,d] of centres){
        const [x,y]=project(p.x+p.length*a,p.y+p.width*b,p.z+p.height*d);
        if(!ctx.isPointInPath(hits[i].path,x*dpr,y*dpr))continue;
        let occluded=false;
        for(let k=i+1;k<hits.length;k++){
          if(hits[k].index===index)continue;
          const rect=rects[k];
          if(rect&&(x<rect.left||x>rect.right||y<rect.top||y>rect.bottom))continue;
          if(ctx.isPointInPath(hits[k].path,x*dpr,y*dpr)){occluded=true;break;}
        }
        if(occluded)continue;
        shown.add(index);
        ctx.save();ctx.translate(x,y);ctx.lineWidth=1.5;
        ctx.fillStyle='#193c64';ctx.strokeStyle='#fff';
        ctx.beginPath();ctx.arc(0,0,10,0,2*Math.PI);ctx.fill();ctx.stroke();
        ctx.strokeStyle=ctx.fillStyle='#ffdc7c';
        ctx.beginPath();ctx.arc(0,-2,3,Math.PI,2*Math.PI);ctx.stroke();ctx.fillRect(-5,-2,10,7);
        ctx.restore();break;
      }
    }
  }
  if(cad?.vacancy){
    // Keep the same projection as the cargo and wash the full frame once,
    // so internal layers stay legible without compounding alpha per face.
    hits.length=0;
    ctx.save();
    ctx.fillStyle=dark?'rgba(15,31,49,.74)':'rgba(249,252,255,.79)';
    ctx.fillRect(0,0,w,h);
    frame(false);
    const {cells,chosen}=cad.vacancy;
    const draw=cells.map((cell,index)=>({cell,index,
      depth:(cell.x+cell.length/2)*s*u-(cell.y+cell.width/2)*c*u+(cell.z+cell.height/2)*v}));
    draw.sort((a,b)=>Number(a.index===chosen)-Number(b.index===chosen)||a.depth-b.depth);
    for(const {cell,index} of draw){
      const focus=index===chosen,lit=chosen<0||focus;
      const pts=corners(cell.x,cell.y,cell.z,cell),outline=new Path2D();
      const base=dark?'#33d2bc':'#009b87';
      for(let axis=0;axis<3;axis++){
        if(Math.abs([s*u,c*u,v][axis])<1e-7)continue;
        const shape=polygon(faces[axis].map(i=>pts[i|(near&end[axis])]));
        outline.addPath(shape);
        ctx.globalAlpha=focus?.85:lit?.55:.14;
        ctx.fillStyle=tint(base,[-.24,.01,.34][axis]);ctx.fill(shape);
        ctx.globalAlpha=lit?1:.45;
        ctx.strokeStyle=dark?'#86ffea':'#006b66';ctx.lineWidth=focus?2:1;
        ctx.stroke(shape);
      }
      hits.push({index,path:outline});
      if(focus){
        const [x,y]=project(cell.x+cell.length/2,cell.y+cell.width/2,cell.z+cell.height/2);
        ctx.font='bold 12px "Segoe UI",sans-serif';
        ctx.textAlign='center';ctx.textBaseline='middle';
        ctx.fillStyle='#075852';ctx.strokeStyle='#fff';ctx.lineWidth=1.5;
        ctx.beginPath();ctx.arc(x,y,13,0,2*Math.PI);ctx.fill();ctx.stroke();
        ctx.fillStyle='#fff';ctx.fillText(String(index+1),x,y);
      }
    }
    ctx.restore();
  }
  frame(true);
  const ink=dark?'#b7cbd4':cad?'#274c7c':'#526875';
  const arrow=(from:Point,to:Point,col:string)=>{
    const angle=Math.atan2(to[1]-from[1],to[0]-from[0]);
    ctx.save();ctx.translate(...to);ctx.rotate(angle);ctx.fillStyle=col;
    ctx.fill(polygon([[0,0],[-9,-2.8],[-9,2.8]]));ctx.restore();
  };
  if(labels){
    // Choose an outer edge for each dimension, keeping its text beyond the cargo.
    for(let k=0;k<3;k++){
      const bit=end[k],d=basis[k],norm=Math.hypot(...d);
      if(norm*dims[k]*scale<68||norm<.2)continue;
      let nx=-d[1]/norm,ny=d[0]/norm;
      if((k===2?(cad?-nx:nx):ny)<0){nx=-nx;ny=-ny;}
      let outer=-Infinity,start=0;
      for(let i=0;i<8;i++)if(!(i&bit)){
        const dot=bounds[i][0]*nx+bounds[i][1]*ny;
        if(dot>outer){outer=dot;start=i;}
      }
      const off=(i:number,r:number):Point=>[bounds[i][0]+nx*r,bounds[i][1]+ny*r];
      if(cad){
        const a=off(start,26),b=off(start|bit,26),col=dark?'#b2c1d0':'#8494ab';
        const text=dims[k].toLocaleString('en-US',{minimumFractionDigits:2});
        ctx.save();
        ctx.font='13px "Segoe UI",sans-serif';
        const gap=ctx.measureText(text).width/2+9,len=norm*dims[k]*scale;
        if(len>=gap*2+20){
          for(const i of [start,start|bit])line(off(i,4),off(i,29),col,1);
          const mx=(a[0]+b[0])/2,my=(a[1]+b[1])/2,ux=(b[0]-a[0])/len,uy=(b[1]-a[1])/len;
          line(a,[mx-gap*ux,my-gap*uy],col,1);line([mx+gap*ux,my+gap*uy],b,col,1);
          arrow(a,b,col);arrow(b,a,col);
          ctx.translate(mx,my);ctx.rotate(Math.atan2(d[1],d[0])+(d[0]<0?Math.PI:0));
          ctx.fillStyle=ink;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(text,0,0);
        }
        ctx.restore();continue;
      }
      const a=off(start,14),b=off(start|bit,14);
      line(a,b,ink,.7);
      for(const i of [start,start|bit])line(off(i,5),off(i,18),ink,.65);
      ctx.save();
      ctx.translate((a[0]+b[0])/2+nx*10,(a[1]+b[1])/2+ny*10);
      ctx.rotate(Math.atan2(d[1],d[0])+(d[0]<0?Math.PI:0));
      ctx.font='500 11px "Segoe UI","Microsoft YaHei",sans-serif';
      ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle=ink;
      ctx.fillText(dims[k]+' mm',0,0);ctx.restore();
    }
  }
  if(w>430&&h>240&&(!cad||cad.axes)){
    const base:Point=cad?[w<1050?43:75,h-(w<1050?40:58)]:[42,h-40];
    ctx.font=cad?'500 12px "Segoe UI",sans-serif':'600 10px "Segoe UI",sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
    for(const [i,stroke] of ['#df694f','#18a580','#448de0'].entries()){
      const [x,y]=basis[i];
      if(Math.hypot(x,y)<.28)continue;
      if(cad){
        const len=(w<1050?26:42)/Math.hypot(x,y),tip:Point=[base[0]+x*len,base[1]+y*len];
        line(base,tip,stroke,1.4);arrow(base,tip,stroke);
        ctx.fillStyle=stroke;ctx.fillText('XYZ'[i],base[0]+x*len*1.24,base[1]+y*len*1.24);
        continue;
      }
      line(base,[base[0]+x*22,base[1]+y*22],stroke,1.8);
      ctx.fillStyle=stroke;ctx.fillText('XYZ'[i],base[0]+x*32,base[1]+y*32);
    }
  }
  return hits;
}

// Paint only the moving object and the contact it would hit. Static faces,
// labels, shadows and lock markers are cached for the duration of a drag.
export function paintMovement(canvas:HTMLCanvasElement,bin:Size,boxes:Placement[],hits:Hit[],
  camera:Camera,preview:Placement,invalid:boolean,conflict?:Placement){
  const ctx=canvas.getContext('2d')!;
  const {yaw,pitch}=camera;
  const {project}=projection(bin,camera,canvas.clientWidth,canvas.clientHeight);
  function line(a:Point,b:Point,stroke:string,width:number){
    ctx.beginPath();ctx.moveTo(...a);ctx.lineTo(...b);
    ctx.lineWidth=width;ctx.strokeStyle=stroke;ctx.stroke();
  }
  ctx.save();
  if(conflict){
    for(const hit of hits)if(boxes[hit.index]===conflict){
      ctx.strokeStyle='#cb2b23';ctx.fillStyle='#f63d3040';ctx.lineWidth=2;
      ctx.fill(hit.path);ctx.stroke(hit.path);
    }
  }
  // A projected contour stays readable even when the real scene would
  // hide the colliding part behind an opaque foreground face.
  const ink=invalid?'#c12720':'#007451',base=invalid?'#fb5248':'#13c387';
  projectLoad([preview],1,yaw,pitch,project,({points,top,shade,edges})=>{
    const path=polygon(points);
    ctx.globalAlpha=.78;ctx.fillStyle=tint(base,top?.36:.1-.25*shade);ctx.fill(path);
    ctx.globalAlpha=1;
    if(edges)edges.forEach((real,i)=>{if(real)line(points[i],points[(i+1)%points.length],ink,2);});
    else{ctx.strokeStyle=ink;ctx.lineWidth=1.7;ctx.stroke(path);}
  });
  const {x,y,z}=preview;
  const origin=project(x,y,z);
  ctx.setLineDash([4,3]);
  line(origin,project(x,0,z),ink,1.2);line(origin,project(0,y,z),ink,1.2);
  line(origin,project(x,y,0),ink,1.2);
  ctx.setLineDash([]);ctx.fillStyle=ink;ctx.strokeStyle='#fff';ctx.lineWidth=1.6;
  ctx.beginPath();ctx.arc(...origin,4.5,0,2*Math.PI);ctx.fill();ctx.stroke();ctx.restore();
}
